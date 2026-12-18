import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ShopAiKeyError } from "./shopaikey-gemini.types";

export function mapShopAiKeyErrorToHttpException(
  err: ShopAiKeyError,
  extra?: { latencyMs?: number; generateContentCalls?: number },
): HttpException {
  const payload = {
    ok: false,
    code: err.code,
    message: err.message,
    httpStatus: err.httpStatus ?? null,
    model: err.options?.model ?? null,
    finishReason: err.options?.finishReason ?? null,
    retryAfterSeconds: err.retryAfterSeconds ?? null,
    ...(extra?.latencyMs !== undefined ? { latencyMs: extra.latencyMs } : {}),
    ...(extra?.generateContentCalls !== undefined
      ? { generateContentCalls: extra.generateContentCalls }
      : {}),
  };

  switch (err.code) {
    case "MISSING_API_KEY":
    case "NO_ELIGIBLE_MODEL":
    case "MODEL_UNSUPPORTED":
    case "BAD_REQUEST":
      return new BadRequestException(payload);
    case "AUTH_ERROR":
      return new HttpException(payload, err.httpStatus ?? HttpStatus.UNAUTHORIZED);
    case "PAYMENT_REQUIRED":
      return new HttpException(payload, HttpStatus.PAYMENT_REQUIRED);
    case "MODEL_NOT_FOUND":
      return new HttpException(payload, HttpStatus.NOT_FOUND);
    case "RATE_LIMIT":
      return new HttpException(payload, HttpStatus.TOO_MANY_REQUESTS);
    case "TIMEOUT":
      return new HttpException(
        { ...payload, httpStatus: HttpStatus.GATEWAY_TIMEOUT },
        HttpStatus.GATEWAY_TIMEOUT,
      );
    case "CIRCUIT_OPEN":
    case "PROVIDER_ERROR":
    case "NETWORK_ERROR":
      return new ServiceUnavailableException(payload);
    default:
      return new BadGatewayException(payload);
  }
}
