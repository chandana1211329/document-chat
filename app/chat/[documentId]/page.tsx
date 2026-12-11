import { ChatWindow } from "@/components/chat/ChatWindow";
export default async function ChatPage({ params }: { params: Promise<{documentId: string}> }) { const { documentId } = await params; return <ChatWindow documentId={documentId} />; }
