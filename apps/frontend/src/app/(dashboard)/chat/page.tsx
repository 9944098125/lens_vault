import type { Metadata } from 'next';
import { ChatView } from '@/features/chat';

export const metadata: Metadata = {
  title: 'AI Chat',
};

export default function ChatPage() {
  return <ChatView />;
}
