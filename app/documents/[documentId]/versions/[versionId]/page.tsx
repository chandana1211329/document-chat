import { VersionPdfViewer } from "@/components/documents/VersionPdfViewer";

export default async function VersionPdfPage({ params, searchParams }: {
  params: Promise<{ documentId: string; versionId: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { documentId, versionId } = await params;
  const query = await searchParams;
  const pageValue = Array.isArray(query.page) ? query.page[0] : query.page;
  const requestedPage = Number(pageValue);
  const pageNumber = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  return <VersionPdfViewer documentId={documentId} versionId={versionId} pageNumber={pageNumber} />;
}
