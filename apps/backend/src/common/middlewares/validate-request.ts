import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { ValidationError } from '../errors/app-error.js';

interface RequestSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

export function validateRequest(schemas: RequestSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const details: Array<{ field: string; message: string; code: string }> = [];

    const targets: Array<{
      key: keyof RequestSchemas;
      value: unknown;
      assign: (v: unknown) => void;
    }> = [
      {
        key: 'body',
        value: req.body,
        assign: (v) => {
          req.body = v;
        },
      },
      {
        key: 'query',
        value: req.query,
        assign: (v) => {
          req.validatedQuery = v;
          Object.defineProperty(req, 'query', {
            value: v,
            writable: true,
            enumerable: true,
            configurable: true,
          });
        },
      },
      {
        key: 'params',
        value: req.params,
        assign: (v) => {
          req.params = v as Request['params'];
        },
      },
    ];

    for (const target of targets) {
      const schema = schemas[target.key];
      if (!schema) continue;

      const parsed = schema.safeParse(target.value);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          details.push({
            field: [target.key, ...issue.path].join('.'),
            message: issue.message,
            code: issue.code,
          });
        }
      } else {
        target.assign(parsed.data);
      }
    }

    if (details.length > 0) {
      next(new ValidationError('Request validation failed', details));
      return;
    }

    next();
  };
}
