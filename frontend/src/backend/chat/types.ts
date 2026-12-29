// Contrat public. Aucun secret ni détail de fournisseur dans la réponse étudiante.
export type ChatLanguage = "fr" | "ar" | "en";
export type ChatResponseType = "answer" | "greeting" | "identity" | "thanks" | "out_of_scope" | "insufficient_evidence" | "clarification" | "prompt_injection";
export interface ChatSource { id: number; documentId: string; documentTitle: string; pageNumber: number; chunkId: string; excerpt: string }
export interface ChatResponse { answer: string; sources: ChatSource[]; language: ChatLanguage; grounded: boolean; responseType: ChatResponseType }
export interface ChatRequest { message: string; requestId: string; conversationId: string }
export interface ChatFailure { error: { code: string; message: string; retryable: boolean }; language: ChatLanguage }
