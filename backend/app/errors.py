"""오류 응답 (fs.md 2-5): {"error": {"code", "message", "fields"}}"""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, fields: dict | None = None):
        self.status, self.code, self.message, self.fields = status, code, message, fields


def bad_request(message: str, fields: dict | None = None) -> ApiError:
    return ApiError(400, "VALIDATION_ERROR", message, fields)


def forbidden() -> ApiError:
    return ApiError(403, "FORBIDDEN", "접근 권한이 없습니다")


def not_found() -> ApiError:
    return ApiError(404, "NOT_FOUND", "찾을 수 없습니다")


def conflict(message: str) -> ApiError:
    return ApiError(409, "STATE_CONFLICT", message)


def _body(code: str, message: str, fields: dict | None = None) -> dict:
    err: dict = {"code": code, "message": message}
    if fields:
        err["fields"] = fields
    return {"error": err}


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api(_: Request, e: ApiError):
        return JSONResponse(_body(e.code, e.message, e.fields), status_code=e.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError):
        fields = {".".join(str(p) for p in err["loc"][1:]) or "body": err["msg"] for err in e.errors()}
        return JSONResponse(_body("VALIDATION_ERROR", "입력값을 확인해 주세요", fields), status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException):
        code = {401: "AUTH_REQUIRED", 403: "FORBIDDEN", 404: "NOT_FOUND", 409: "STATE_CONFLICT"}.get(e.status_code, "ERROR")
        message = "찾을 수 없습니다" if e.status_code == 404 else str(e.detail)
        return JSONResponse(_body(code, message), status_code=e.status_code)
