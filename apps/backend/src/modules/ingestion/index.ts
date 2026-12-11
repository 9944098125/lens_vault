/**
 * Ingestion module boundary: exports the document extraction pipeline while reserving
 * chunking for the next implementation stage.
 */
export * from '../documents/chunking/index.js';
export * from '../documents/extraction/index.js';
