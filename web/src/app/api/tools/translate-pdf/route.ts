import { handleTranslatePdf } from "@/lib/translate/routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => handleTranslatePdf(req);
