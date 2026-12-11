import type {
  ChunkType,
  DocumentStatus,
  ExtractionMethod,
  MessageRole,
  ProcessingStageStatus,
  VersionProcessingStatus,
} from '../enums/index.js';

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  avatar?: string | null;
  isEmailVerified: boolean;
  isActive: boolean;
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AuthenticatedUser = UserSummary;

export interface AuthResponse {
  user: AuthenticatedUser;
}

export interface LogoutResponse {
  loggedOut: boolean;
}

export interface DocumentSummary {
  id: string;
  ownerId: string;
  title: string;
  originalFileName: string;
  mimeType: string;
  fileExtension: string;
  fileSize: number;
  status: DocumentStatus;
  currentVersionId: string | null;
  totalPages: number;
  totalChunks: number;
  wordCount?: number;
  lastProcessedAt?: string | null;
  processingError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DocumentSortOption = 'newest' | 'oldest' | 'title_asc' | 'size_desc';

export interface DocumentVersionSummary {
  id: string;
  documentId: string;
  versionNumber: number;
  originalFileName: string;
  fileSize: number;
  mimeType: string;
  processingStatus: VersionProcessingStatus;
  extractedTextStatus: ProcessingStageStatus;
  embeddingStatus: ProcessingStageStatus;
  totalPages: number;
  totalChunks: number;
  wordCount?: number;
  characterCount?: number;
  extractionWarnings?: string[];
  extractionStartedAt?: string | null;
  extractionCompletedAt?: string | null;
  extractionError?: string | null;
  chunkingStartedAt?: string | null;
  chunkingCompletedAt?: string | null;
  chunkingError?: string | null;
  embeddingModel?: string | null;
  embeddingDimensions?: number | null;
  embeddingStartedAt?: string | null;
  embeddingCompletedAt?: string | null;
  embeddingError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentDetailResponse {
  document: DocumentSummary;
  versions?: DocumentVersionSummary[];
}

export interface DeleteDocumentResponse {
  deleted: boolean;
  documentId: string;
}

export interface CitationReference {
  citationId?: string;
  documentId: string;
  documentVersionId: string;
  versionNumber?: number;
  chunkId: string;
  documentTitle: string;
  filename?: string;
  pageNumber: number | null;
  pageRange?: { start: number; end: number } | null;
  heading?: string | null;
  headingPath?: string[];
  quotedText: string;
  relevanceScore?: number;
}

export interface ChatMessageSummary {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  citations: CitationReference[];
  documentVersionIds?: string[];
  insufficientEvidence?: boolean;
  model?: string | null;
  tokenUsage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } | null;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  ownerId: string;
  title: string;
  documentIds: string[];
  messageCount: number;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationDetailResponse {
  conversation: ConversationSummary;
  messages: ChatMessageSummary[];
}

export interface SendMessageResponse {
  conversation: ConversationSummary;
  userMessage: ChatMessageSummary;
  assistantMessage: ChatMessageSummary;
}

export interface DeleteConversationResponse {
  deleted: boolean;
  conversationId: string;
}

export interface RetrievedChunkMetadata {
  sourceType?: 'pdf' | 'docx';
  pageNumber: number | null;
  pageRange: { start: number; end: number } | null;
  sectionTitle: string | null;
  headingPath: string[];
  containsTable: boolean;
  chunkType: ChunkType;
  extractionMethod: ExtractionMethod;
}

export interface RetrievedChunkSource {
  chunkId: string;
  documentId: string;
  documentVersionId: string;
  versionNumber: number;
  documentTitle: string;
  originalFileName: string;
  chunkIndex: number;
  content: string;
  similarityScore: number;
  metadata: RetrievedChunkMetadata;
}

export interface RetrievalSearchResponse {
  query: string;
  results: RetrievedChunkSource[];
  metadata: {
    returnedCount: number;
    candidateCount: number;
    topK: number;
    searchedDocumentCount: number;
    model: string;
    dimensions: number;
    totalContextCharacters: number;
  };
}

export interface VerifiedAnswerCitation {
  citationId: string;
  documentId: string;
  documentVersionId: string;
  versionNumber: number;
  chunkId: string;
  chunkIndex: number;
  filename: string;
  documentTitle: string;
  pageNumber: number | null;
  pageRange: { start: number; end: number } | null;
  heading: string | null;
  headingPath: string[];
  excerpt: string;
  similarityScore: number;
}

export interface QaAnswerResponse {
  question: string;
  answer: string;
  citations: VerifiedAnswerCitation[];
  insufficientEvidence: boolean;
  metadata: {
    model: string | null;
    promptVersion: string;
    retrievedChunkCount: number;
    contextChunkCount: number;
    truncatedContext: boolean;
    rejectedCitationCount: number;
    tokenUsage?: {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
    } | null;
  };
}
