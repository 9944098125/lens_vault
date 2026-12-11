import type { Request } from 'express';
import type { Types } from 'mongoose';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../common/errors/app-error.js';
import { type IdInput, toObjectId } from '../../common/utils/object-id.js';

export interface OwnerFilter {
  ownerId: Types.ObjectId;
}

export interface OwnedResourceFilter extends OwnerFilter {
  _id: Types.ObjectId;
}

export function resolveAuthenticatedOwnerId(req: Request): Types.ObjectId {
  const userId = req.user?.id ?? req.authUser?.userId;
  if (!userId) {
    throw new UnauthorizedError('Authentication required');
  }
  return toObjectId(userId, 'ownerId');
}

export function buildOwnerFilter(ownerId: IdInput): OwnerFilter {
  return {
    ownerId: toObjectId(ownerId, 'ownerId'),
  };
}

export function buildOwnedResourceFilter(
  resourceId: IdInput,
  ownerId: IdInput,
  resourceLabel = 'resourceId',
): OwnedResourceFilter {
  return {
    _id: toObjectId(resourceId, resourceLabel),
    ownerId: toObjectId(ownerId, 'ownerId'),
  };
}

export function assertSameOwner(
  actualOwnerId: IdInput,
  expectedOwnerId: IdInput,
  resourceName = 'resource',
): void {
  const actual = toObjectId(actualOwnerId, 'actualOwnerId').toString();
  const expected = toObjectId(expectedOwnerId, 'expectedOwnerId').toString();

  if (actual !== expected) {
    throw new ForbiddenError(`Access denied to ${resourceName}`);
  }
}

export function assertOwnedResource<T extends { ownerId: IdInput }>(
  resource: T | null | undefined,
  authenticatedOwnerId: IdInput,
  resourceName = 'resource',
): T {
  if (!resource) {
    throw new NotFoundError(`${resourceName} not found`);
  }
  assertSameOwner(resource.ownerId, authenticatedOwnerId, resourceName);
  return resource;
}
