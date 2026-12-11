import pdf from "pdf-parse";

export type PdfPage = { pageNumber: number; text: string };
export async function parsePdf(buffer: Buffer): Promise<PdfPage[]> {
  const pages: PdfPage[] = [];
  await pdf(buffer, {
    pagerender: async (page: { pageIndex: number; getTextContent: (o: object) => Promise<{ items: Array<{ str?: string; transform?: number[] }> }> }) => {
      const result = await page.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: false });
      let text = "";
      let lastY: number | undefined;
      for (const item of result.items) {
        if (!item.str) continue;
        const y = item.transform?.[5];
        if (lastY !== undefined && y !== undefined && Math.abs(y - lastY) > 2) text += "\n";
        text += `${item.str} `;
        lastY = y;
      }
      pages.push({ pageNumber: page.pageIndex + 1, text: text.replace(/[\t ]+/g, " ").replace(/\n{3,}/g, "\n\n").trim() });
      return text;
    }
  });
  return pages.sort((a, b) => a.pageNumber - b.pageNumber).filter(p => p.text.length > 0);
}
