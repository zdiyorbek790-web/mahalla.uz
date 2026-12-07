import base64
import json
import os
import re
import secrets
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from fastapi.security import HTTPBasic
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import MetaData, Table, and_, create_engine, func, inspect, select
from sqlalchemy.exc import SQLAlchemyError


BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:password@localhost:5432/hokimiyat",
)
APP_ENV = os.getenv("APP_ENV", "development").casefold()
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "")

if bool(ADMIN_USERNAME) != bool(ADMIN_PASSWORD):
    raise RuntimeError("Set both ADMIN_USERNAME and ADMIN_PASSWORD.")
if APP_ENV == "production":
    if not ADMIN_USERNAME:
        raise RuntimeError("Set ADMIN_USERNAME and ADMIN_PASSWORD in production.")
    if len(ADMIN_PASSWORD) < 16:
        raise RuntimeError("ADMIN_PASSWORD must be at least 16 characters.")

TABLES = {
    "xodimlar": {"label": "Xodimlar", "names": ("xodimlar", "xodim")},
    "mahalla_amaliy": {
        "label": "Mahallalar",
        "names": ("mahalla_amaliy", "mahalla", "mahallalar"),
    },
    "loyihalar": {"label": "Loyihalar", "names": ("loyihalar", "loyiha")},
    "murojaatlar": {"label": "Murojaatlar", "names": ("murojaatlar", "murojaat")},
    "qarorlar": {"label": "Qarorlar", "names": ("qarorlar", "qaror")},
}

engine = create_engine(DATABASE_URL, pool_pre_ping=True)
metadata = MetaData()
app = FastAPI(title="Mahalla.uz")
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")
admin_auth = HTTPBasic(auto_error=False)


@app.middleware("http")
async def require_admin_auth(request: Request, call_next) -> Response:
    if request.url.path == "/api/health" or not ADMIN_USERNAME:
        return await call_next(request)

    credentials = await admin_auth(request)
    if credentials is None or not (
        secrets.compare_digest(
            credentials.username.encode("utf-8"),
            ADMIN_USERNAME.encode("utf-8"),
        )
        and secrets.compare_digest(
            credentials.password.encode("utf-8"),
            ADMIN_PASSWORD.encode("utf-8"),
        )
    ):
        return Response(
            content="Authentication required",
            status_code=401,
            headers={"WWW-Authenticate": 'Basic realm="Mahalla.uz admin", charset="UTF-8"'},
        )
    return await call_next(request)


class RecordInput(BaseModel):
    values: dict[str, Any]


def normalize_table_name(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.casefold())


def discover_tables() -> dict[str, tuple[Table, int] | None]:
    try:
        inspector = inspect(engine)
        schemas = [
            schema
            for schema in inspector.get_schema_names()
            if schema != "information_schema" and not schema.startswith("pg_")
        ]
        tables_by_schema = {
            schema: inspector.get_table_names(schema=schema)
            for schema in schemas
        }
        discovered: dict[str, tuple[Table, int] | None] = {}
        for key, definition in TABLES.items():
            candidates = [
                (rank, schema, table_name)
                for rank, aliases in enumerate(definition["names"])
                for schema in schemas
                for table_name in tables_by_schema[schema]
                if normalize_table_name(table_name) == normalize_table_name(aliases)
            ]
            reflected: list[tuple[Table, int, int]] = []
            for rank, schema, table_name in candidates:
                table = Table(
                    table_name,
                    metadata,
                    schema=schema,
                    autoload_with=engine,
                )
                with engine.connect() as connection:
                    row_count = connection.scalar(
                        select(func.count()).select_from(table)
                    )
                reflected.append((table, int(row_count or 0), rank))

            if reflected:
                table, row_count, _ = min(
                    reflected,
                    key=lambda candidate: (
                        -candidate[1],
                        candidate[2],
                        candidate[0].schema != "public",
                        candidate[0].schema or "",
                        candidate[0].name,
                    ),
                )
                discovered[key] = (table, row_count)
            else:
                discovered[key] = None
        return discovered
    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=503,
            detail=f"Could not inspect the database: {error}",
        ) from error


def get_table(table_name: str) -> Table:
    if table_name not in TABLES:
        raise HTTPException(status_code=404, detail="Table not found")

    discovered = discover_tables()
    match = discovered[table_name]
    if match is None:
        aliases = ", ".join(TABLES[table_name]["names"])
        raise HTTPException(
            status_code=404,
            detail=f"No table matching '{aliases}' was found in the user schemas",
        )
    return match[0]


def get_primary_key(table: Table) -> list[Any]:
    columns = list(table.primary_key.columns)
    if not columns:
        raise HTTPException(
            status_code=409,
            detail=f"Table '{table.name}' has no primary key for record editing",
        )
    return columns


def encode_record_id(table: Table, row: dict[str, Any]) -> str | None:
    keys = list(table.primary_key.columns)
    if not keys:
        return None
    values = {column.name: row[column.name] for column in keys}
    encoded = base64.urlsafe_b64encode(
        json.dumps(values, separators=(",", ":"), default=str).encode("utf-8")
    )
    return encoded.decode("ascii").rstrip("=")


def decode_record_id(table: Table, record_id: str) -> dict[str, Any]:
    keys = get_primary_key(table)
    try:
        padded_id = record_id + "=" * (-len(record_id) % 4)
        values = json.loads(base64.urlsafe_b64decode(padded_id).decode("utf-8"))
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=400, detail="Invalid record ID") from error

    expected_keys = {column.name for column in keys}
    if not isinstance(values, dict) or set(values) != expected_keys:
        raise HTTPException(status_code=400, detail="Invalid record ID")
    return values


def record_response(table: Table, row: Any) -> dict[str, Any]:
    values = dict(row)
    return {"id": encode_record_id(table, values), "values": values}


def key_condition(table: Table, key_values: dict[str, Any]) -> Any:
    return and_(
        *(column == key_values[column.name] for column in get_primary_key(table))
    )


def writable_values(
    table: Table,
    values: dict[str, Any],
    allow_primary_keys: bool = False,
) -> dict[str, Any]:
    columns = {column.name: column for column in table.columns}
    unknown = set(values) - set(columns)
    if unknown:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown column(s): {', '.join(sorted(unknown))}",
        )

    writable = {
        name: value
        for name, value in values.items()
        if (allow_primary_keys or not columns[name].primary_key)
        and not columns[name].computed
        and not columns[name].identity
    }
    return writable


def handle_database_error(error: SQLAlchemyError) -> HTTPException:
    return HTTPException(
        status_code=503,
        detail=f"Database operation failed: {error}",
    )


@app.get("/", include_in_schema=False)
def home() -> FileResponse:
    return FileResponse(BASE_DIR / "static" / "index.html")


def first_column(table: Table | None, names: tuple[str, ...]) -> Any | None:
    if table is None:
        return None
    for name in names:
        column = table.c.get(name)
        if column is not None:
            return column
    primary_keys = list(table.primary_key.columns)
    return primary_keys[0] if len(primary_keys) == 1 else None


@app.get("/api/qarorlar")
def get_qarorlar() -> list[dict[str, Any]]:
    qarorlar = get_table("qarorlar")
    xodimlar_match = discover_tables()["xodimlar"]
    mahallalar_match = discover_tables()["mahalla_amaliy"]
    xodimlar = xodimlar_match[0] if xodimlar_match else None
    mahallalar = mahallalar_match[0] if mahallalar_match else None

    try:
        columns: list[Any] = [qarorlar]
        from_obj: Any = qarorlar

        xodim_fk = first_column(qarorlar, ("xodim_id", "xodim"))
        xodim_key = first_column(xodimlar, ("xodim_id", "id"))
        if xodimlar is not None and xodim_fk is not None and xodim_key is not None:
            from_obj = from_obj.outerjoin(xodimlar, xodim_fk == xodim_key)
            xodim_name = first_column(
                xodimlar,
                ("fio", "fish", "full_name", "ism_familiya", "ism", "first_name"),
            )
            if xodim_name is not None:
                columns.append(xodim_name.label("xodim_fish"))

        mahalla_fk = first_column(qarorlar, ("mahalla_id", "mahalla"))
        mahalla_key = first_column(mahallalar, ("mahalla_id", "id"))
        if mahallalar is not None and mahalla_fk is not None and mahalla_key is not None:
            from_obj = from_obj.outerjoin(mahallalar, mahalla_fk == mahalla_key)
            mahalla_name = first_column(
                mahallalar, ("mahalla_nomi", "nomi", "mahalla")
            )
            if mahalla_name is not None:
                columns.append(mahalla_name.label("mahalla_nomi"))

        order_column = first_column(qarorlar, ("qaror_id", "id"))
        statement = select(*columns).select_from(from_obj)
        if order_column is not None:
            statement = statement.order_by(order_column.asc())
        with engine.connect() as connection:
            return [dict(row) for row in connection.execute(statement).mappings()]
    except SQLAlchemyError as error:
        raise handle_database_error(error) from error


@app.get("/api/xodim/{xodim_id}")
def get_xodim_detail(xodim_id: int) -> dict[str, Any]:
    xodimlar = get_table("xodimlar")
    xodim_key = first_column(xodimlar, ("xodim_id", "id"))
    if xodim_key is None:
        raise HTTPException(status_code=409, detail="Xodim ID ustuni topilmadi")
    try:
        with engine.connect() as connection:
            row = connection.execute(
                select(xodimlar).where(xodim_key == xodim_id)
            ).mappings().first()
            if row is None:
                raise HTTPException(status_code=404, detail="Xodim topilmadi")
            data = dict(row)
            mahalla_name = data.get("mahalla") or data.get("mahalla_nomi")
            mahalla_id = data.get("mahalla_id")
            if not mahalla_name and mahalla_id is not None:
                mahallalar_match = discover_tables()["mahalla_amaliy"]
                if mahallalar_match:
                    mahallalar = mahallalar_match[0]
                    mahalla_key = first_column(mahallalar, ("mahalla_id", "id"))
                    if mahalla_key is not None:
                        mahalla_row = connection.execute(
                            select(mahallalar).where(mahalla_key == mahalla_id)
                        ).mappings().first()
                        if mahalla_row:
                            mahalla_name = (
                                mahalla_row.get("mahalla_nomi")
                                or mahalla_row.get("nomi")
                            )
            return {
                "id": data.get(xodim_key.name, xodim_id),
                "fish": (
                    data.get("fio")
                    or data.get("fish")
                    or data.get("full_name")
                    or data.get("ism_familiya")
                    or "Ko'rsatilmagan"
                ),
                "lavozim": data.get("lavozim") or data.get("position") or "Ko'rsatilmagan",
                "telefon": (
                    data.get("telefon")
                    or data.get("tel")
                    or data.get("phone")
                    or "Ko'rsatilmagan"
                ),
                "mahalla": mahalla_name or "Biriktirilmagan",
            }
    except SQLAlchemyError as error:
        raise handle_database_error(error) from error


@app.get("/api/health")
def health() -> dict[str, str]:
    try:
        with engine.connect() as connection:
            connection.exec_driver_sql("SELECT 1")
    except SQLAlchemyError as error:
        raise handle_database_error(error) from error
    return {"status": "ok"}


@app.get("/api/tables")
def list_tables() -> list[dict[str, Any]]:
    discovered = discover_tables()
    return [
        {
            "key": key,
            "label": definition["label"],
            "name": match[0].name if match else None,
            "schema": match[0].schema if match else None,
            "rows": match[1] if match else 0,
            "available": match is not None,
        }
        for key, definition in TABLES.items()
        for match in [discovered[key]]
    ]


@app.get("/api/tables/{table_name}")
def list_records(
    table_name: str,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    table = get_table(table_name)
    columns = [
        {
            "name": column.name,
            "type": str(column.type),
            "nullable": column.nullable,
            "primary_key": column.primary_key,
            "generated": bool(
                column.computed
                or column.identity
                or column.autoincrement is True
                or column is table.autoincrement_column
                or (column.primary_key and column.server_default is not None)
            ),
        }
        for column in table.columns
    ]
    try:
        with engine.connect() as connection:
            query = select(table)
            if table_name == "loyihalar" and "qaror_id" in table.c:
                qaror_table = get_table("qarorlar")
                qaror_id_column = qaror_table.c.get("qaror_id")
                if qaror_id_column is None:
                    qaror_id_column = qaror_table.c.get("id")
                if qaror_id_column is None:
                    primary_keys = list(qaror_table.primary_key.columns)
                    if len(primary_keys) == 1:
                        qaror_id_column = primary_keys[0]
                if qaror_id_column is None:
                    raise HTTPException(
                        status_code=409,
                        detail="Qarorlar jadvalida bog'lanish uchun ID ustuni topilmadi",
                    )
                if "qaror_raqami" not in qaror_table.c or "qaror_nomi" not in qaror_table.c:
                    raise HTTPException(
                        status_code=409,
                        detail="Qarorlar jadvalida qaror_raqami yoki qaror_nomi ustuni topilmadi",
                    )
                query = (
                    select(
                        table,
                        qaror_table.c.qaror_raqami.label("qaror_raqami"),
                        qaror_table.c.qaror_nomi.label("qaror_nomi"),
                    )
                    .select_from(
                        table.outerjoin(
                            qaror_table,
                            table.c.qaror_id == qaror_id_column,
                        )
                    )
                )
            rows = connection.execute(query.limit(limit).offset(offset)).mappings()
            records = [record_response(table, row) for row in rows]
    except SQLAlchemyError as error:
        raise handle_database_error(error) from error

    return {
        "name": table.name,
        "schema": table.schema,
        "key": table_name,
        "label": TABLES[table_name]["label"],
        "columns": columns,
        "records": records,
        "limit": limit,
        "offset": offset,
    }


@app.post("/api/tables/{table_name}", status_code=201)
def create_record(table_name: str, payload: RecordInput) -> dict[str, Any]:
    table = get_table(table_name)
    values = writable_values(table, payload.values, allow_primary_keys=True)
    try:
        with engine.begin() as connection:
            row = connection.execute(
                table.insert().values(**values).returning(*table.columns)
            ).mappings().one()
    except SQLAlchemyError as error:
        raise handle_database_error(error) from error
    return record_response(table, row)


@app.patch("/api/tables/{table_name}/{record_id}")
def update_record(
    table_name: str,
    record_id: str,
    payload: RecordInput,
) -> dict[str, Any]:
    table = get_table(table_name)
    values = writable_values(table, payload.values)
    if not values:
        raise HTTPException(status_code=422, detail="No editable values provided")
    condition = key_condition(table, decode_record_id(table, record_id))

    try:
        with engine.begin() as connection:
            row = connection.execute(
                table.update()
                .where(condition)
                .values(**values)
                .returning(*table.columns)
            ).mappings().one_or_none()
    except SQLAlchemyError as error:
        raise handle_database_error(error) from error
    if row is None:
        raise HTTPException(status_code=404, detail="Record not found")
    return record_response(table, row)


@app.delete("/api/tables/{table_name}/{record_id}")
def delete_record(table_name: str, record_id: str) -> dict[str, bool]:
    table = get_table(table_name)
    condition = key_condition(table, decode_record_id(table, record_id))
    try:
        with engine.begin() as connection:
            result = connection.execute(table.delete().where(condition))
    except SQLAlchemyError as error:
        raise handle_database_error(error) from error
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Record not found")
    return {"deleted": True}
