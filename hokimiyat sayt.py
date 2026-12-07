import base64
import json
import os
import re
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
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
            rows = connection.execute(
                select(table).limit(limit).offset(offset)
            ).mappings()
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
