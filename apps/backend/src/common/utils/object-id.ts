import { Types } from 'mongoose';
import { BadRequestError } from '../errors/app-error.js';

export type IdInput = string | Types.ObjectId;

export function isValidObjectId(value: IdInput): boolean {
  if (value instanceof Types.ObjectId) {
    return true;
  }
  return Types.ObjectId.isValid(value) && new Types.ObjectId(value).toString() === value;
}

export function toObjectId(value: IdInput, label = 'identifier'): Types.ObjectId {
  if (value instanceof Types.ObjectId) {
    return value;
  }

  if (!isValidObjectId(value)) {
    throw new BadRequestError(`Invalid ${label} format`);
  }

  return new Types.ObjectId(value);
}
