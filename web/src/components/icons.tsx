import {
  Combine, Scissors, LayoutList, RotateCw, GitCompare, Minimize2, Wrench, ScanText, Archive, ImageDown,
  FileText, Presentation, Sheet, ImagePlus, Code, FileType, Images, TextSelect, Hash, Stamp, Crop, PenLine,
  Scaling, FileImage, Lock, LockOpen, EyeOff, ScanLine, FileMinus2, FileOutput, FileCode2, Languages, FilePen, Workflow, ClipboardList, ReceiptText, FileCheck2, ShieldCheck, BookOpen, BookText, FileCode, Mail, Table2, Heading1, Aperture, Camera, Globe, Image, PenTool, Layers, FileX2, CopyMinus, Weight, BookMarked, type LucideIcon,
} from "lucide-react";

export const TOOL_ICONS: Record<string, LucideIcon> = {
  "remove-blank-pages": FileX2, "remove-duplicate-pages": CopyMinus, "split-pdf-by-size": Weight, "split-pdf-by-bookmarks": BookMarked, "merge-pdf": Combine, "split-pdf": Scissors, "organize-pdf": LayoutList, "rotate-pdf": RotateCw, workflows: Workflow, "compare-pdf": GitCompare, "remove-pages": FileMinus2, "extract-pages": FileOutput, "pdf-to-markdown": FileCode2, "invoice-reader": ReceiptText, "xml-to-danfe": FileCheck2, "sanitize-pdf": ShieldCheck,
  "compress-pdf": Minimize2, "repair-pdf": Wrench, "ocr-pdf": ScanText, "pdf-to-pdfa": Archive, "compress-image": ImageDown,
  "word-to-pdf": FileText, "powerpoint-to-pdf": Presentation, "excel-to-pdf": Sheet, "jpg-to-pdf": ImagePlus, "html-to-pdf": Code,
  "pdf-to-word": FileType, "pdf-to-powerpoint": Presentation, "pdf-to-excel": Sheet, "pdf-to-jpg": Images, "extract-text": TextSelect,
  "edit-pdf": FilePen, "pdf-forms": ClipboardList, "page-numbers": Hash, watermark: Stamp, "crop-pdf": Crop, "sign-pdf": PenLine, "resize-image": Scaling, "convert-to-jpg": FileImage,
  "scan-to-pdf": ScanLine, "protect-pdf": Lock, "unlock-pdf": LockOpen, "redact-pdf": EyeOff, "translate-pdf": Languages,
  "epub-to-pdf": BookOpen, "pdf-to-epub": BookText, "pdf-to-html": FileCode, "markdown-to-pdf": Heading1, "eml-to-pdf": Mail, "csv-to-pdf": Table2,
  "dxf-to-pdf": Scaling, "pdf-to-dxf": PenTool,
  "heic-to-pdf": Aperture, "heic-to-jpg": Camera, "webp-to-pdf": Globe, "webp-to-png": Image, "tiff-to-pdf": Layers, "pdf-to-png": Image, "pdf-to-svg": PenTool,
};
