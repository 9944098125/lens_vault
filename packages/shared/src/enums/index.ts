export enum UserRole {
  USER = 'user',
  ADMIN = 'admin',
}

export enum DocumentFileType {
  PDF = 'pdf',
  DOCX = 'docx',
  TXT = 'txt',
  MD = 'md',
}

export enum DocumentStatus {
  UPLOADING = 'uploading',
  UPLOADED = 'uploaded',
  EXTRACTING = 'extracting',
  EXTRACTED = 'extracted',
  EXTRACTION_FAILED = 'extraction_failed',
  CHUNKING = 'chunking',
  CHUNKED = 'chunked',
  CHUNKING_FAILED = 'chunking_failed',
  EMBEDDING = 'embedding',
  INDEXED = 'indexed',
  EMBEDDING_FAILED = 'embedding_failed',
  PROCESSING = 'processing',
  READY = 'ready',
  FAILED = 'failed',
  DELETING = 'deleting',
  DELETED = 'deleted',
}

export enum VersionProcessingStatus {
  PENDING = 'pending',
  EXTRACTING = 'extracting',
  EXTRACTED = 'extracted',
  EXTRACTION_FAILED = 'extraction_failed',
  CHUNKING = 'chunking',
  CHUNKED = 'chunked',
  CHUNKING_FAILED = 'chunking_failed',
  EMBEDDING = 'embedding',
  INDEXED = 'indexed',
  EMBEDDING_FAILED = 'embedding_failed',
  PROCESSING = 'processing',
  READY = 'ready',
  FAILED = 'failed',
  RETIRED = 'retired',
  DELETING = 'deleting',
  DELETED = 'deleted',
}

export enum ProcessingStageStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export enum ChunkType {
  PARAGRAPH = 'paragraph',
  HEADING = 'heading',
  LIST = 'list',
  TABLE = 'table',
  CODE = 'code',
  OTHER = 'other',
}

export enum ExtractionMethod {
  PDFJS = 'pdfjs',
  MAMMOTH = 'mammoth',
  UTF8 = 'utf8',
}

export enum MessageRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system',
}

export enum ErrorCode {
  BAD_REQUEST = 'BAD_REQUEST',
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  UNAUTHORIZED = 'UNAUTHORIZED',
  FORBIDDEN = 'FORBIDDEN',
  NOT_FOUND = 'NOT_FOUND',
  CONFLICT = 'CONFLICT',
  PAYLOAD_TOO_LARGE = 'PAYLOAD_TOO_LARGE',
  UNSUPPORTED_MEDIA_TYPE = 'UNSUPPORTED_MEDIA_TYPE',
  RATE_LIMIT_EXCEEDED = 'RATE_LIMIT_EXCEEDED',
  DATABASE_ERROR = 'DATABASE_ERROR',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE = 'SERVICE_UNAVAILABLE',
}
