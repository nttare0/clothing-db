// Store Operations Manual, embedded as base64 JSON so it can be served from an
// authenticated route handler (app/(app)/help/manual.pdf/route.ts) without
// relying on serverless file tracing. Regenerate from the master PDF with:
//   python3 -c "import base64,json,pathlib;\
//   data = pathlib.Path('MASTER.pdf').read_bytes();\
//   pathlib.Path('lib/server/manual-pdf.json').write_text(json.dumps(\
//     {'filename': 'ClothFlow-Store-Operations-Manual.pdf', 'base64': base64.b64encode(data).decode()},\
//     separators=(',', ':')))"
import manualPdf from "./manual-pdf.json";

export const MANUAL_PDF_FILENAME: string = manualPdf.filename;
export const MANUAL_PDF_BASE64: string = manualPdf.base64;
