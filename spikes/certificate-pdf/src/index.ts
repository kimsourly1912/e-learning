import loraRegular from "@expo-google-fonts/lora/400Regular/Lora_400Regular.ttf";
import loraBold from "@expo-google-fonts/lora/700Bold/Lora_700Bold.ttf";
import { buildCertificatePdf } from "./certificate";

interface Env {
  SITE_ORIGIN: string;
}

// Fixed sample row. The real app builds the PDF from the certificates table (M11).
const SAMPLE = {
  certificateId: "7GqLx2VbN9pRtY4kWm3sZa",
  fullName: "Sokha Chan",
  courseTitle: "Introduction to Web Development",
  issuedOn: "11 December 2026",
};

async function handleRequest(request: Request, env: Env) {
  const url = new URL(request.url);
  if (request.method !== "GET" || url.pathname !== "/certificate.pdf") {
    return new Response("Not found. Try GET /certificate.pdf", { status: 404 });
  }

  const bytes = await buildCertificatePdf({
    data: SAMPLE,
    fonts: { regular: loraRegular, bold: loraBold },
    siteOrigin: env.SITE_ORIGIN,
  });

  return new Response(bytes, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="certificate-${SAMPLE.certificateId}.pdf"`,
      "cache-control": "no-store",
    },
  });
}

export default {
  fetch: handleRequest,
} satisfies ExportedHandler<Env>;
