import { BadGatewayException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { config } from './config.js';

/** Client for the Decimal engine. Every authoritative figure in the API comes through here. */
@Injectable()
export class CalcClient {
  async call<T = any>(path: string, body: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${config.calcUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-calc-secret': config.calcSecret },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new BadGatewayException('The calculation service is unavailable.');
    }
    if (res.status === 422) {
      // A refusal the engine explains in words, such as an unreadable document, is the user's to fix.
      const detail = await res.json().then((b: any) => (typeof b?.detail === 'string' ? b.detail : null), () => null);
      if (detail) throw new UnprocessableEntityException(detail);
    }
    if (!res.ok) throw new BadGatewayException(`The calculation service rejected the request (${res.status}).`);
    return res.json() as Promise<T>;
  }
}
