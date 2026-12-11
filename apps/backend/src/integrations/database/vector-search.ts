import type { Types } from 'mongoose';
import { BadRequestError } from '../../common/errors/app-error.js';
import { type IdInput, toObjectId } from '../../common/utils/object-id.js';

export interface VectorSearchPreFilterInput {
  ownerId: IdInput;
  documentVersionIds: IdInput[];
  documentIds?: IdInput[];
}

export interface VectorSearchPreFilter {
  ownerId: Types.ObjectId;
  documentVersionId: { $in: Types.ObjectId[] };
  documentId?: { $in: Types.ObjectId[] };
}

/**
 * Builds the mandatory Atlas Vector Search pre-filter enforcing strict user
 * isolation and active document version isolation before vector similarity scoring.
 */
export function buildVectorSearchPreFilter(
  input: VectorSearchPreFilterInput,
): VectorSearchPreFilter {
  const ownerId = toObjectId(input.ownerId, 'ownerId');

  if (input.documentVersionIds.length === 0) {
    throw new BadRequestError('At least one active documentVersionId is required for retrieval');
  }

  const filter: VectorSearchPreFilter = {
    ownerId,
    documentVersionId: {
      $in: input.documentVersionIds.map((id) => toObjectId(id, 'documentVersionId')),
    },
  };

  if (input.documentIds && input.documentIds.length > 0) {
    filter.documentId = {
      $in: input.documentIds.map((id) => toObjectId(id, 'documentId')),
    };
  }

  return filter;
}
