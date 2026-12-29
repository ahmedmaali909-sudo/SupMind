export type Source = { file: string; page?: number; id?: number; documentId?: string; chunkId?: string; excerpt?: string };

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string; // Markdown pour les réponses
  answerId?: string;
  sources?: Source[];
};

export type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  updatedAt: number;
};
