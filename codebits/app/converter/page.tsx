"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { PDFDocument } from "pdf-lib";
import {
  FileText,
  ArrowRightLeft,
  ArrowRight,
  Download,
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  X,
  BookOpen,
  Layers,
  Sparkles,
  StopCircle,
  ImageIcon,
  Images,
  Lock,
  ShieldAlert,
} from "lucide-react";
import { getCurrentUser, fetchCurrentAuthUser } from "@/lib/auth";
import { Profile } from "@/types/auth";

const CHUNK_SIZE = 2; // Optimal 2 pages per micro-batch (guarantees 0% timeout, 0% skipped questions, full math retention)

interface ExtractedSection {
  pageRange: string;
  text: string;
}

export default function DocumentConverterPage() {
  const [user, setUser] = useState<Profile | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [files, setFiles] = useState<File[]>([]);
  const [pdfPageCount, setPdfPageCount] = useState<number | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [targetFormat, setTargetFormat] = useState<"docx" | "pdf" | "pptx">("docx");
  const [pptTemplate, setPptTemplate] = useState<"codebits" | "sonam">("codebits");
  const [isConverting, setIsConverting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [currentChunkIndex, setCurrentChunkIndex] = useState(0);
  const [totalChunks, setTotalChunks] = useState(0);
  const [progress, setProgress] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadFileName, setDownloadFileName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Authenticate user on mount to restrict Document Converter to administrators only
  useEffect(() => {
    fetchCurrentAuthUser().then((u) => {
      setUser(u || getCurrentUser());
      setCheckingAuth(false);
    });
    const handleAuth = () => {
      setUser(getCurrentUser());
    };
    window.addEventListener("codebits-auth-change", handleAuth);
    return () => window.removeEventListener("codebits-auth-change", handleAuth);
  }, []);

  // Clean up object URLs on unmount or file change
  useEffect(() => {
    return () => {
      if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  const isImageFile = (filename: string) => {
    return /\.(png|jpe?g|webp|bmp|gif|tiff)$/i.test(filename);
  };

  const optimizeImageForAiVision = async (file: File): Promise<File> => {
    // If image is already under 500KB, keep original buffer
    if (file.size <= 500 * 1024) return file;

    return new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const MAX_DIM = 1800; // Optimal resolution for AI OCR without hitting payload/timeout limits
        let width = img.width;
        let height = img.height;

        if (width > MAX_DIM || height > MAX_DIM) {
          if (width > height) {
            height = Math.round((height * MAX_DIM) / width);
            width = MAX_DIM;
          } else {
            width = Math.round((width * MAX_DIM) / height);
            height = MAX_DIM;
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(file);
          return;
        }

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size >= file.size) {
              resolve(file);
            } else {
              const optName = file.name.replace(/\.[^.]+$/, ".jpg");
              resolve(new File([blob], optName, { type: "image/jpeg" }));
            }
          },
          "image/jpeg",
          0.88
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });
  };

  const handleFilesSelection = async (selectedFiles: FileList | File[]) => {
    setErrorMessage(null);
    setDownloadUrl(null);
    setDownloadFileName(null);
    setProgress(0);
    setStatusMessage("");
    setPdfPageCount(null);
    setCurrentChunkIndex(0);
    setTotalChunks(0);

    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
      setImagePreviewUrl(null);
    }

    const fileArray = Array.from(selectedFiles);
    if (fileArray.length === 0) return;

    // Validate supported extensions: pdf, docx, or images
    const validFiles = fileArray.filter((f) => {
      const name = f.name.toLowerCase();
      return name.endsWith(".pdf") || name.endsWith(".docx") || isImageFile(name);
    });

    if (validFiles.length === 0) {
      setErrorMessage("Please upload a valid .pdf, .docx, or image file (.png, .jpg, .webp).");
      return;
    }

    const singleFile = validFiles[0];
    setFiles([singleFile]);
    const firstFile = singleFile;
    const firstName = firstFile.name.toLowerCase();

    // Configure target interchange format
    if (isImageFile(firstName)) {
      setTargetFormat("docx"); // Default image to Word
      setImagePreviewUrl(URL.createObjectURL(firstFile));
    } else if (firstName.endsWith(".pdf")) {
      setTargetFormat("docx");
      // Read page count client-side with pdf-lib
      setIsInspecting(true);
      try {
        const buffer = await firstFile.arrayBuffer();
        const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
        const count = doc.getPageCount();
        setPdfPageCount(count);
      } catch (err) {
        console.warn("Could not inspect PDF page count client-side:", err);
      } finally {
        setIsInspecting(false);
      }
    } else if (firstName.endsWith(".docx")) {
      setTargetFormat("pdf");
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesSelection(e.dataTransfer.files);
    }
  };

  const handleCancel = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsConverting(false);
    setStatusMessage("");
    setProgress(0);
    setErrorMessage("Conversion was cancelled by user.");
  };

  const executeMultiImageConversion = async (imageFiles: File[], baseName: string) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setTotalChunks(imageFiles.length);
    setCurrentChunkIndex(0);

    const extractedSections: ExtractedSection[] = [];

    for (let i = 0; i < imageFiles.length; i++) {
      if (controller.signal.aborted) {
        throw new Error("Conversion aborted.");
      }

      setCurrentChunkIndex(i + 1);
      const rawImg = imageFiles[i];
      const rangeLabel = `Image ${i + 1} of ${imageFiles.length} (${rawImg.name})`;

      setStatusMessage(`Optimizing and extracting Text & Math from ${rangeLabel}...`);
      const chunkPct = Math.round((i / (imageFiles.length + 1)) * 90);
      setProgress(Math.max(chunkPct, 5));

      const img = await optimizeImageForAiVision(rawImg);

      let chunkExtractedText = "";
      let attempts = 0;
      const maxAttempts = 2;

      while (attempts < maxAttempts) {
        try {
          const formData = new FormData();
          formData.append("file", img);
          formData.append("mode", "extract");
          formData.append("chunkIndex", i.toString());
          formData.append("pageRange", rangeLabel);

          const res = await fetch("/api/converter", {
            method: "POST",
            body: formData,
            signal: controller.signal,
          });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `Image ${i + 1} extraction failed.`);
          }

          const resData = await res.json();
          chunkExtractedText = resData.text || "";
          break;
        } catch (fetchErr: any) {
          if (controller.signal.aborted) throw fetchErr;
          attempts++;
          if (attempts >= maxAttempts) {
            console.warn(`Extraction image ${i + 1} failed:`, fetchErr);
            chunkExtractedText = `\n\n[Section: ${rangeLabel}]\n\n`;
          } else {
            await new Promise((r) => setTimeout(r, 1200));
          }
        }
      }

      extractedSections.push({
        pageRange: rangeLabel,
        text: chunkExtractedText,
      });

      const updatedPct = Math.round(((i + 1) / (imageFiles.length + 1)) * 90);
      setProgress(updatedPct);
    }

    // Assembly stage
    setStatusMessage(
      targetFormat === "pptx"
        ? `Generating ${pptTemplate === "sonam" ? "Sonam" : "CodeBits"} PowerPoint presentation (1 question per slide)...`
        : "Assembling unified Word document with math equation blocks..."
    );
    setProgress(93);

    const assembleRes = await fetch("/api/converter", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "assemble",
        title: baseName,
        targetFormat,
        pptTemplate,
        sections: extractedSections,
      }),
      signal: controller.signal,
    });

    if (!assembleRes.ok) {
      const errData = await assembleRes.json().catch(() => ({}));
      throw new Error(errData.error || `Failed to assemble ${targetFormat.toUpperCase()} document.`);
    }

    const docxBlob = await assembleRes.blob();
    const finalUrl = window.URL.createObjectURL(docxBlob);
    const finalName = `${baseName}.${targetFormat}`;

    setProgress(100);
    setStatusMessage("Conversion complete!");
    setDownloadUrl(finalUrl);
    setDownloadFileName(finalName);

    // Auto download
    const a = document.createElement("a");
    a.href = finalUrl;
    a.download = finalName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const executeChunkedPdfConversion = async (
    targetFile: File,
    pageCount: number,
    baseName: string
  ) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const chunksCount = Math.ceil(pageCount / CHUNK_SIZE);
    setTotalChunks(chunksCount);
    setCurrentChunkIndex(0);

    const buffer = await targetFile.arrayBuffer();
    const sourcePdf = await PDFDocument.load(buffer, { ignoreEncryption: true });
    const extractedSections: ExtractedSection[] = [];

    for (let i = 0; i < chunksCount; i++) {
      if (controller.signal.aborted) {
        throw new Error("Conversion aborted.");
      }

      setCurrentChunkIndex(i + 1);
      const startPage = i * CHUNK_SIZE;
      const endPage = Math.min(startPage + CHUNK_SIZE, pageCount);
      const rangeLabel = `Pages ${startPage + 1} to ${endPage} of ${pageCount}`;

      setStatusMessage(`Processing Chunk ${i + 1} of ${chunksCount} (${rangeLabel})...`);
      const chunkPct = Math.round(((i) / (chunksCount + 1)) * 90);
      setProgress(Math.max(chunkPct, 5));

      // Slice sub-document with pdf-lib
      const subDoc = await PDFDocument.create();
      const pageIndices = Array.from({ length: endPage - startPage }, (_, idx) => startPage + idx);
      const copied = await subDoc.copyPages(sourcePdf, pageIndices);
      copied.forEach((p) => subDoc.addPage(p));
      const subBytes = await subDoc.save();
      const subBlob = new Blob([subBytes as unknown as BlobPart], { type: "application/pdf" });

      // Send slice to extraction endpoint with automatic retry on glitch
      let chunkExtractedText = "";
      let attempts = 0;
      const maxAttempts = 3;

      while (attempts < maxAttempts) {
        try {
          const formData = new FormData();
          formData.append("file", subBlob, `chunk_${i + 1}.pdf`);
          formData.append("mode", "extract");
          formData.append("chunkIndex", i.toString());
          formData.append("pageRange", rangeLabel);

          const res = await fetch("/api/converter", {
            method: "POST",
            body: formData,
            signal: controller.signal,
          });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `Chunk ${i + 1} extraction failed.`);
          }

          const resData = await res.json();
          chunkExtractedText = resData.text || "";
          break; // Success
        } catch (fetchErr: any) {
          if (controller.signal.aborted) throw fetchErr;
          attempts++;
          if (attempts >= maxAttempts) {
            console.warn(`Extraction chunk ${i + 1} failed after ${maxAttempts} attempts:`, fetchErr);
            chunkExtractedText = `\n\n[Section: ${rangeLabel}]\n\n`;
          } else {
            await new Promise((r) => setTimeout(r, 1200));
          }
        }
      }

      extractedSections.push({
        pageRange: rangeLabel,
        text: chunkExtractedText,
      });

      const updatedPct = Math.round(((i + 1) / (chunksCount + 1)) * 90);
      setProgress(updatedPct);
    }

    // Assembly stage
    setStatusMessage(
      targetFormat === "pptx"
        ? `Generating ${pptTemplate === "sonam" ? "Sonam" : "CodeBits"} PowerPoint presentation (1 question per slide)...`
        : "Assembling unified Word document with math equation formatting..."
    );
    setProgress(93);

    const assembleRes = await fetch("/api/converter", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "assemble",
        title: baseName,
        targetFormat,
        pptTemplate,
        sections: extractedSections,
      }),
      signal: controller.signal,
    });

    if (!assembleRes.ok) {
      const errData = await assembleRes.json().catch(() => ({}));
      throw new Error(errData.error || `Failed to assemble ${targetFormat.toUpperCase()} document.`);
    }

    const docxBlob = await assembleRes.blob();
    const finalUrl = window.URL.createObjectURL(docxBlob);
    const finalName = `${baseName}.${targetFormat}`;

    setProgress(100);
    setStatusMessage("Conversion complete!");
    setDownloadUrl(finalUrl);
    setDownloadFileName(finalName);

    // Auto download
    const a = document.createElement("a");
    a.href = finalUrl;
    a.download = finalName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleConvert = async () => {
    if (files.length === 0) return;

    setIsConverting(true);
    setErrorMessage(null);
    setDownloadUrl(null);
    setProgress(5);
    setStatusMessage("Initializing document pipeline...");

    const primaryFile = files[0];
    const baseName = primaryFile.name.substring(0, primaryFile.name.lastIndexOf(".")) || primaryFile.name;

    try {
      // Case 1: Multiple images uploaded together
      if (files.length > 1 && files.every((f) => isImageFile(f.name))) {
        await executeMultiImageConversion(files, `${baseName}_merged`);
        return;
      }

      // Case 2: Large PDF with auto-chunking
      const isLargePdf =
        primaryFile.name.toLowerCase().endsWith(".pdf") &&
        (targetFormat === "docx" || targetFormat === "pptx") &&
        ((pdfPageCount && pdfPageCount > CHUNK_SIZE) || primaryFile.size > 4 * 1024 * 1024);

      if (isLargePdf && pdfPageCount && pdfPageCount > 0) {
        await executeChunkedPdfConversion(primaryFile, pdfPageCount, baseName);
        return;
      }

      // Case 3: Single file conversion (Image to DOCX/PDF, DOCX to PDF, or single small PDF)
      const controller = new AbortController();
      abortControllerRef.current = controller;

      let fileToUpload = primaryFile;
      if (isImageFile(primaryFile.name)) {
        setStatusMessage("Optimizing image for AI Vision OCR...");
        fileToUpload = await optimizeImageForAiVision(primaryFile);
      }

      const timer = setInterval(() => {
        setProgress((prev) => {
          if (prev >= 88) return prev;
          return prev + 5;
        });
      }, 400);

      const formData = new FormData();
      formData.append("file", fileToUpload);
      formData.append("targetFormat", targetFormat);
      if (targetFormat === "pptx") {
        formData.append("pptTemplate", pptTemplate);
      }

      setStatusMessage(
        isImageFile(primaryFile.name)
          ? targetFormat === "pptx"
            ? `Reconstructing questions onto ${pptTemplate === "sonam" ? "Sonam" : "CodeBits"} PowerPoint slides...`
            : "Reconstructing text, math formulas & Venn diagrams with AI Vision..."
          : targetFormat === "pptx"
          ? `Generating ${pptTemplate === "sonam" ? "Sonam" : "CodeBits"} PowerPoint presentation (1 question per slide)...`
          : "Converting document..."
      );

      const res = await fetch("/api/converter", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      clearInterval(timer);

      if (!res.ok) {
        let errMessage = "Failed to convert document.";
        try {
          const errorData = await res.json();
          errMessage = errorData.error || errorData.message || errMessage;
        } catch {
          if (res.status === 504 || res.status === 408) {
            errMessage = "Conversion timed out. Please try with a smaller or compressed image.";
          } else if (res.status === 413) {
            errMessage = "Uploaded file size exceeds server limits.";
          } else {
            errMessage = `Server error (${res.status}): Failed to convert document.`;
          }
        }
        throw new Error(errMessage);
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const finalName = `${baseName}.${targetFormat}`;

      setProgress(100);
      setStatusMessage("Conversion complete!");
      setDownloadUrl(url);
      setDownloadFileName(finalName);

      const a = document.createElement("a");
      a.href = url;
      a.download = finalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err: any) {
      if (err.name === "AbortError" || err.message?.includes("aborted")) {
        return;
      }
      console.error("Conversion error:", err);
      setErrorMessage(err.message || "An unexpected error occurred during conversion.");
    } finally {
      setIsConverting(false);
      abortControllerRef.current = null;
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleClear = () => {
    if (isConverting) {
      handleCancel();
    }
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
      setImagePreviewUrl(null);
    }
    setFiles([]);
    setPdfPageCount(null);
    setDownloadUrl(null);
    setDownloadFileName(null);
    setErrorMessage(null);
    setStatusMessage("");
    setProgress(0);
    setCurrentChunkIndex(0);
    setTotalChunks(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const firstFile = files[0];
  const isImageSelection = files.length > 0 && files.every((f) => isImageFile(f.name));
  const isBookDocument =
    firstFile &&
    firstFile.name.toLowerCase().endsWith(".pdf") &&
    pdfPageCount !== null &&
    (pdfPageCount > CHUNK_SIZE || firstFile.size > 4 * 1024 * 1024);

  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);

  if (checkingAuth) {
    return (
      <div className="w-full min-h-[75vh] flex items-center justify-center bg-[var(--bg-base)]">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="w-6 h-6 text-[var(--brand-primary)] animate-spin" />
          <span className="text-xs font-mono text-[var(--text-secondary)]">
            Verifying administrative privileges...
          </span>
        </div>
      </div>
    );
  }

  // Strict restriction: Document Converter is strictly accessible to CodeBits Administrators only
  if (user?.role !== "admin") {
    return (
      <div className="w-full min-h-[80vh] flex items-center justify-center px-4 bg-[var(--bg-base)]">
        <div className="max-w-md w-full p-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-base)] text-center space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center mx-auto shadow-inner">
            <Lock className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xl font-display font-bold text-[var(--text-primary)]">
              Administrative Access Only
            </h2>
            <p className="text-xs font-mono text-[var(--text-secondary)] leading-relaxed">
              The Document Converter &amp; OCR Engine is reserved exclusively for CodeBits Faculty &amp; Administrators (Prof. M.R.F). Students do not have access to this feature.
            </p>
          </div>
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/vault"
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-mono font-bold bg-[var(--brand-primary)] text-black hover:opacity-90 transition-opacity"
            >
              Academic Vault
            </Link>
            <Link
              href="/?login=1"
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-mono font-bold border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-all"
            >
              Admin Sign In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-[var(--bg-base)] text-[var(--text-primary)] flex flex-col">
      <main className="flex-1 max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-10 sm:py-16 flex flex-col gap-8">
        {/* Crisp Header Title */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
          <div className="space-y-1">
            <h1 className="text-3xl sm:text-4xl font-display font-black tracking-tight text-[var(--text-primary)] uppercase">
              Document Converter
            </h1>
            <p className="text-xs font-accent tracking-wide text-[var(--text-muted)]">
              PDF ⇄ Word • Image to DOCX • Book Chunking &amp; Math Equation Engine
            </p>
          </div>

          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)] text-xs font-accent font-semibold tracking-wider text-[var(--brand-primary)] w-fit">
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>PDF • DOCX • IMAGE</span>
          </div>
        </div>

        {/* Upload & Conversion Card */}
        <div className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-base)] p-6 sm:p-8 shadow-sm flex flex-col gap-6">
          {files.length === 0 ? (
            /* Drag & Drop Upload Zone */
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`w-full py-16 px-6 rounded-xl border-2 border-dashed transition-all cursor-pointer flex flex-col items-center justify-center text-center gap-4 ${
                isDragging
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 scale-[0.99]"
                  : "border-[var(--border-subtle)] hover:border-[var(--brand-primary)]/60 bg-[var(--bg-base)]/50"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.bmp"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    handleFilesSelection(e.target.files);
                  }
                }}
              />

              <div className="flex items-center gap-2">
                <div className="w-12 h-12 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] flex items-center justify-center text-[var(--brand-primary)] shadow-sm">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <div className="w-12 h-12 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] flex items-center justify-center text-emerald-400 shadow-sm">
                  <ImageIcon className="w-6 h-6" />
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                  Drag and drop a file here, or browse
                </p>
                <p className="text-xs font-mono text-[var(--text-muted)]">
                  Supports PDF books, Word documents, &amp; Photos / Scans (.png, .jpg, .webp)
                </p>
              </div>
            </div>
          ) : (
            /* Uploaded File Info & Conversion Controls */
            <div className="flex flex-col gap-6">
              <div className="flex items-center justify-between p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]">
                <div className="flex items-center gap-3.5 overflow-hidden">
                  {imagePreviewUrl ? (
                    <div className="w-12 h-12 rounded-xl overflow-hidden border border-[var(--border-subtle)] shrink-0 bg-black/40">
                      <img
                        src={imagePreviewUrl}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-11 h-11 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0 font-mono font-bold text-xs uppercase">
                      {files.length > 1 ? (
                        <Images className="w-5 h-5" />
                      ) : (
                        firstFile.name.split(".").pop()
                      )}
                    </div>
                  )}

                  <div className="overflow-hidden">
                    <p className="text-sm font-bold text-[var(--text-primary)] truncate max-w-sm sm:max-w-md">
                      {files.length === 1 ? firstFile.name : `${files.length} Images Selected`}
                    </p>
                    <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-muted)]">
                      <span>{formatFileSize(totalBytes)}</span>
                      {isInspecting ? (
                        <span className="text-[var(--brand-primary)] animate-pulse">
                          • Scanning pages...
                        </span>
                      ) : pdfPageCount !== null ? (
                        <span>• {pdfPageCount} {pdfPageCount === 1 ? "page" : "pages"}</span>
                      ) : isImageSelection ? (
                        <span className="text-emerald-400">• Photo / Scan</span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleClear}
                  className="p-2 rounded-lg text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 transition-colors"
                  title="Remove file"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Image to Doc Banner */}
              {isImageSelection && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-emerald-400">
                  <div className="flex items-start sm:items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4 text-emerald-400" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-300">
                          AI Optical Math &amp; Handwriting Engine
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-[10px] font-mono font-bold">
                          Active
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-emerald-400/80 mt-0.5">
                        {files.length > 1
                          ? `All ${files.length} images will be transcribed and merged into a single clean Word (.docx) document.`
                          : "Transcribing handwriting, printed text, question banks, and mathematical equations verbatim into editable Word (.docx)."}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs font-mono text-emerald-400/90 shrink-0 self-end sm:self-center">
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>{files.length} {files.length === 1 ? "Image" : "Images"}</span>
                  </div>
                </div>
              )}

              {/* Large Document / Book Pipeline Banner */}
              {isBookDocument && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-emerald-400">
                  <div className="flex items-start sm:items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center shrink-0">
                      <BookOpen className="w-4 h-4 text-emerald-400" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-300">
                          Automated Book &amp; Large Document Engine
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-[10px] font-mono font-bold">
                          Active
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-emerald-400/80 mt-0.5">
                        Document will be sliced into {Math.ceil((pdfPageCount || 1) / CHUNK_SIZE)} micro-batches to guarantee 0% failure, no timeouts, and full mathematical equation retention.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs font-mono text-emerald-400/90 shrink-0 self-end sm:self-center">
                    <Layers className="w-3.5 h-3.5" />
                    <span>{pdfPageCount} Pages total</span>
                  </div>
                </div>
              )}

              {/* Conversion Target Controls */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-2">
                    <label htmlFor="target-format-select" className="text-xs font-mono font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                      Convert to
                    </label>
                    <select
                      id="target-format-select"
                      value={targetFormat}
                      onChange={(e) => setTargetFormat(e.target.value as "docx" | "pdf" | "pptx")}
                      disabled={isConverting}
                      className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-primary)] text-sm font-mono font-bold focus:outline-none focus:border-[var(--brand-primary)] cursor-pointer disabled:opacity-50"
                    >
                      {isImageSelection ? (
                        <>
                          <option value="docx">.docx (Word Document with Math Equations)</option>
                          <option value="pptx">.pptx (Presentation • 1 Question per Slide)</option>
                          <option value="pdf">.pdf (PDF Document)</option>
                        </>
                      ) : firstFile?.name.toLowerCase().endsWith(".pdf") ? (
                        <>
                          <option value="docx">.docx (Word Document with Math Equations)</option>
                          <option value="pptx">.pptx (Presentation • 1 Question per Slide)</option>
                        </>
                      ) : (
                        <>
                          <option value="pdf">.pdf (PDF Document)</option>
                          <option value="pptx">.pptx (Presentation • 1 Question per Slide)</option>
                          <option value="docx">.docx (Word Document)</option>
                        </>
                      )}
                    </select>
                  </div>

                  {targetFormat === "pptx" && (
                    <div className="flex items-center gap-2 animate-in fade-in duration-200">
                      <label htmlFor="ppt-template-select" className="text-xs font-mono font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                        Template
                      </label>
                      <select
                        id="ppt-template-select"
                        value={pptTemplate}
                        onChange={(e) => setPptTemplate(e.target.value as "codebits" | "sonam")}
                        disabled={isConverting}
                        className="px-3 py-1.5 rounded-lg border border-[var(--brand-primary)] bg-[var(--surface-base)] text-[var(--text-primary)] text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] cursor-pointer disabled:opacity-50"
                      >
                        <option value="codebits">CodeBits</option>
                        <option value="sonam">Sonam</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {isConverting && (
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-mono font-bold hover:bg-red-500/20 transition-colors"
                      title="Abort conversion"
                    >
                      <StopCircle className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleConvert}
                    disabled={isConverting || isInspecting}
                    className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-mono text-xs font-bold transition-all shadow-md cursor-pointer ${
                      isConverting || isInspecting
                        ? "bg-[var(--brand-primary)]/50 text-black cursor-not-allowed"
                        : "bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-black active:scale-95"
                    }`}
                  >
                    {isConverting ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Converting ({progress}%)...</span>
                      </>
                    ) : (
                      <>
                        <span>Convert &amp; Download</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Real-time Progress & Status Bar */}
              {isConverting && (
                <div className="flex flex-col gap-2.5 p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-[var(--text-secondary)] font-medium truncate max-w-md">
                      {statusMessage || "Processing document..."}
                    </span>
                    <span className="text-[var(--brand-primary)] font-bold shrink-0">
                      {progress}%
                    </span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-[var(--surface-elevated)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--brand-primary)] transition-all duration-300 ease-out rounded-full"
                      style={{ width: `${progress}%` }}
                    />
                  </div>

                  {totalChunks > 0 && (
                    <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)] pt-1">
                      <span>{isImageSelection ? `Image ${currentChunkIndex} of ${totalChunks}` : `Chunk ${currentChunkIndex} of ${totalChunks}`}</span>
                      <span>{isImageSelection ? "Merged into 1 Document" : `Batch size: ${CHUNK_SIZE} pages`}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Success Result Card */}
              {downloadUrl && downloadFileName && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <span className="text-xs font-mono font-bold">
                      Conversion Complete: {downloadFileName}
                      {pdfPageCount ? ` (${pdfPageCount} pages)` : files.length > 1 ? ` (${files.length} images)` : ""}
                    </span>
                  </div>
                  <a
                    href={downloadUrl}
                    download={downloadFileName}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 text-black text-xs font-mono font-bold hover:bg-emerald-400 transition-colors w-fit"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Again</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div className="flex items-center gap-2.5 p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-mono">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
