import { ChatWindow } from "@/components/chat/ChatWindow";
export default async function ChatPage({ params, searchParams }: {
  params: Promise<{ documentId: string }>;
  searchParams: Promise<{ versionId?: string | string[]; chatId?: string | string[] }>;
}) {
  const { documentId } = await params;
  const query = await searchParams;
  const versionId = Array.isArray(query.versionId) ? query.versionId[0] : query.versionId;
  const chatId = Array.isArray(query.chatId) ? query.chatId[0] : query.chatId;
  return <ChatWindow documentId={documentId} initialVersionId={versionId} initialChatId={chatId} />;
}
