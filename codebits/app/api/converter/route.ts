import { NextRequest, NextResponse } from "next/server";
import { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun, AlignmentType } from "docx";
import mammoth from "mammoth";
import { jsPDF } from "jspdf";
import { generateContentWithFailover } from "@/lib/ai/gemini";
import { buildMathParagraph, cleanMathSymbols, buildDocumentElements } from "@/lib/converter/mathDocxFormatter";
import { buildPptxPresentation } from "@/lib/converter/pptxSlideGenerator";
import sharp from "sharp";
import { verifySessionToken, COOKIE_NAME } from "@/lib/auth-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // Extended timeout for AI document analysis

// Pure JS fallback to extract text from PDF streams without native worker dependencies
function extractRawTextFromPdfBuffer(buffer: Buffer): string {
  try {
    const str = buffer.toString("binary");
    const textChunks: string[] = [];
    const streamRegex = /stream[\r\n]+([\s\S]*?)[\r\n]+endstream/g;
    let match: RegExpExecArray | null;

    while ((match = streamRegex.exec(str)) !== null) {
      const streamData = match[1];
      const btEtRegex = /BT[\s\S]*?ET/g;
      let btMatch: RegExpExecArray | null;

      while ((btMatch = btEtRegex.exec(streamData)) !== null) {
        const block = btMatch[0];
        const tjRegex = /\((.*?)\)\s*Tj/g;
        let tjMatch: RegExpExecArray | null;

        while ((tjMatch = tjRegex.exec(block)) !== null) {
          textChunks.push(tjMatch[1]);
        }
      }
    }

    return textChunks.join(" ").replace(/\\([()\\])/g, "$1").trim();
  } catch {
    return "";
  }
}

const VERBATIM_SYSTEM_INSTRUCTION =
  "You are an academic OCR document scanner and mathematical formatter. Convert all printed questions, options, formulas, answer keys, and printed solutions from the provided pages into clean structured Markdown with LaTeX equations. In multi-column pages, always process the left column completely from top to bottom before moving to the right column. Do not invent your own solutions; faithfully capture whatever is printed on the pages.";

function stripAiGeneratedSolutions(text: string): string {
  if (!text) return "";
  let cleaned = text;
  // Guard against AI hallucinated derivations when solving was forbidden
  cleaned = cleaned.replace(/\n+\s*(?:\*\*|###?\s*)\s*Circuit Component Summary:?[\s\S]*$/i, "");
  cleaned = cleaned.replace(/\n+\s*(?:\*\*|###?\s*)\s*Circuit Analysis:?[\s\S]*$/i, "");
  cleaned = cleaned.replace(/\n+\s*(?:\*\*|###?\s*)\s*AI Generated Solution:?[\s\S]*$/i, "");
  // Strip outer accidental code fences if the entire response is wrapped in ```
  if (cleaned.startsWith("```") && cleaned.endsWith("```")) {
    cleaned = cleaned.replace(/^```[a-zA-Z]*\n?/, "").replace(/\n?```$/, "");
  }
  // Strip any leading conversational intro lines (e.g. "Here is the transcribed text...")
  cleaned = cleaned.replace(/^Here (?:is|are) the [^\n]*[:.]\s*\n+(?:---\s*\n+)?/i, "");
  return cleaned.trim();
}

async function processDiagramBoundingBoxes(text: string, imageBuffer: Buffer): Promise<string> {
  if (!text || (!text.includes("[EXTRACT_BOX:") && !text.includes("[DIAGRAM:"))) return text;
  try {
    const meta = await sharp(imageBuffer).metadata();
    const imgW = meta.width || 1000;
    const imgH = meta.height || 1000;

    const regex = /\[(?:EXTRACT_BOX|DIAGRAM):\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\]/gi;
    let match: RegExpExecArray | null;
    let resultText = text;

    while ((match = regex.exec(text)) !== null) {
      const fullMatch = match[0];
      const ymin = parseInt(match[1], 10);
      const xmin = parseInt(match[2], 10);
      const ymax = parseInt(match[3], 10);
      const xmax = parseInt(match[4], 10);

      // If bounding box spans most of the image (>70% width and height) or is [0, 0, 1000, 1000],
      // use the full image directly without cropping, cleaned and normalized!
      if ((xmax - xmin >= 700 && ymax - ymin >= 700) || (ymin === 0 && xmin === 0 && ymax === 1000 && xmax === 1000)) {
        const fullCleaned = await sharp(imageBuffer)
          .normalize()
          .sharpen()
          .png()
          .toBuffer();
        resultText = resultText.replace(fullMatch, `[DIAGRAM_IMAGE: ${fullCleaned.toString("base64")}]`);
        continue;
      }

      // Add a 5% margin to prevent cutting off hooks, pins, or labels at the edges
      const padY = Math.round((ymax - ymin) * 0.05);
      const padX = Math.round((xmax - xmin) * 0.05);
      const safeYmin = Math.max(0, ymin - padY);
      const safeXmin = Math.max(0, xmin - padX);
      const safeYmax = Math.min(1000, ymax + padY);
      const safeXmax = Math.min(1000, xmax + padX);

      const top = Math.max(0, Math.min(imgH - 10, Math.round((safeYmin / 1000) * imgH)));
      const left = Math.max(0, Math.min(imgW - 10, Math.round((safeXmin / 1000) * imgW)));
      const w = Math.max(20, Math.min(imgW - left, Math.round(((safeXmax - safeXmin) / 1000) * imgW)));
      const h = Math.max(20, Math.min(imgH - top, Math.round(((safeYmax - safeYmin) / 1000) * imgH)));

      const cropped = await sharp(imageBuffer)
        .extract({ left, top, width: w, height: h })
        .png()
        .toBuffer();

      const b64 = cropped.toString("base64");
      resultText = resultText.replace(fullMatch, `[DIAGRAM_IMAGE: ${b64}]`);
    }

    return resultText;
  } catch (err) {
    console.warn("Could not crop diagram bounding box:", err);
    return text;
  }
}

function getAcademicReconstructionPrompt(options: { isImage: boolean; rangeLabel?: string }) {
  const { isImage, rangeLabel } = options;
  const label = rangeLabel ? ` for ${rangeLabel}` : "";
  const intro = isImage
    ? `You are an elite academic document and mathematical question scanner. Accurately transcribe all printed text, handwritten equations, questions, matrices, and tables from this image${label}.`
    : `You are a master academic document and mathematical question bank reconstruction engine. Accurately transcribe all text, sections, questions, matrices, and tables from this document${label}.`;

  return `${intro}

CRITICAL INSTRUCTION: COMPLETE EXTRACTION (ZERO SKIPPED QUESTIONS):
- YOU ARE A STRICT DOCUMENT RECONSTRUCTION AND LATEX FORMATTING ENGINE.
- Do NOT invent unprinted solutions or calculate answers on your own.
- Capture ALL printed questions, options, answer key tables, and printed hints and solutions as they appear on the pages, formatted in clean Markdown and LaTeX.
- NEVER skip or truncate any question or option. Every single question must be captured.

CRITICAL TWO-COLUMN AND MULTI-COLUMN READING ORDER:
- When a page has two columns (Left Column and Right Column):
  * You MUST transcribe COLUMN 1 (LEFT COLUMN) completely from top to bottom first.
  * Only after the left column is completely finished, transcribe COLUMN 2 (RIGHT COLUMN) from top to bottom.
  * UNDER NO CIRCUMSTANCES should you read horizontally across both columns (Z-pattern). Never interweave Question 1 on the left with Question 7 on the right.
  * Always preserve natural sequential question ordering: Question 1, 2, 3, 4, 5, 6... then Question 7, 8, 9, 10, 11, 12...

CRITICAL FRACTION AND RADICAL INTEGRITY (NO COLLAPSED NUMBERS):
- Every fraction MUST be formatted as vertical LaTeX \\frac{numerator}{denominator} (e.g. \\frac{12}{13}\\cos x + \\frac{5}{13}\\sin x). NEVER fuse numbers into "1213cos x" or "513sin x"!
- Every square root MUST be formatted as \\sqrt{...} (e.g. \\frac{\\sqrt{3}-1}{2\\sqrt{2}}). NEVER drop radicals or collapse to "3-122"!
- Every exponent MUST be formatted with braces (e.g. a^2 + b^2). NEVER flatten to "a2 + b2"!
- Inverse trigonometric functions MUST use proper backslash notation: \\sin^{-1}, \\cos^{-1}, \\tan^{-1}, \\cot^{-1}, \\sec^{-1}, \\csc^{-1}.

CRITICAL MATHEMATICS, PHYSICS, CHEMISTRY & EQUATION RULES:
1. MATHEMATICAL SYMBOLS & ADVANCED CALCULUS:
- Preserve all calculus operations verbatim:
  - Integration: single (\\int), double (\\iint), triple (\\iiint), contour/surface (\\oint), with limits (e.g. \\int_{0}^{\\infty} f(x) dx, \\int_{a}^{b}).
  - Differentiation: ordinary derivatives (\\frac{dy}{dx}, \\frac{d^2 y}{dx^2}), partial derivatives (\\frac{\\partial u}{\\partial t}, \\frac{\\partial^2 u}{\\partial x^2}), gradients/divergence/curl (\\nabla, \\nabla \\cdot \\vec{F}, \\nabla \\times \\vec{F}, \\nabla^2).
  - Summations (\\sum_{i=1}^n), products (\\prod), limits (\\lim_{x \\to 0}), and roots (\\sqrt{x}, \\sqrt[n]{x}).
- PROPER FRACTIONS & RATIONAL EXPRESSIONS (MANDATORY):
  - ALWAYS format every fraction, rational function, or division as vertical LaTeX \\frac{numerator}{denominator} (or \\dfrac{...}{...}), e.g.: \\frac{1}{2}, \\frac{\\sqrt{3}}{2}, \\frac{1}{8}, \\frac{x}{2}, \\frac{y}{2}, \\frac{\\pi}{10}, \\frac{4x}{x^2+y^2}, \\frac{5\\tan\\theta - 10\\tan^3\\theta + \\tan^5\\theta}{1 - 10\\tan^2\\theta + 5\\tan^4\\theta}, \\frac{x^2}{\\cosh^2\\beta}.
  - NEVER output linear slash fractions like (1 / 2), 1/2, or (a / b) - ALWAYS use \\frac{...}{...}!
- Enclose all mathematical expressions in standard dollar signs: $...$ for inline and $$...$$ for display equations.

2. PHYSICS EQUATIONS & VECTORS:
- Reconstruct all physical laws and equations (Mechanics, Electrodynamics, Thermodynamics, Quantum, Optics, Relativity):
  - Vectors with arrows: \\vec{v}, \\vec{F}, \\vec{E}, \\vec{B}, \\vec{a}, \\vec{p}
  - Unit vectors with hats: \\hat{i}, \\hat{j}, \\hat{k}, \\hat{n}
  - Time derivatives: \\dot{x}, \\ddot{x}, \\dot{\\theta}
  - Quantum & atomic symbols: \\hbar (reduced Planck constant), \\lambda (wavelength), \\nu (frequency), \\psi/\\Psi (wavefunction), \\rho, \\sigma, \\tau, \\mu_0, \\epsilon_0.

3. ACADEMIC DIAGRAMS, CIRCUITS, MECHANICS & SCHEMATICS:
- PROTOCOL A: ADAPTIVE EXTRACTION (MANDATORY FOR SCANNED EXAM PAPERS & IMAGES):
  * If the input image or page contains an existing diagram, circuit (BEEE ladder, bridge, mesh, AC/DC), mechanics diagram (pulleys, cables, trusses, beams, friction blocks, FBDs), graph, or figure:
    DO NOT GUESS OR ESTIMATE ARBITRARY COORDINATES!
    DO NOT TRY TO REDRAW COMPLEX CIRCUITS OR MECHANICS NETWORKS FROM SCRATCH!
    Locate the diagram on the page and output its exact bounding box coordinates:
    [EXTRACT_BOX: ymin, xmin, ymax, xmax]
    (normalized coordinates 0 to 1000: ymin, xmin, ymax, xmax).
    The backend vision pipeline will extract the exact 100% accurate diagram, remove all paper background so it is completely transparent, and recolor lines cleanly (yellow for PPTX, black for Word).
  * If the uploaded image is solely a diagram without question text:
    Output: [EXTRACT_BOX: 0, 0, 1000, 1000].
- PROTOCOL B: PROGRAMMATIC COMPILATION / VECTOR BLUEPRINT (ONLY FOR BRAND NEW FIGURES FROM TEXT):
  * If the user input is pure text without an existing image, or explicitly asks to draw a brand-new figure from scratch:
    Output a clean vector SVG graphic block without white background cards: \`\`\`svg <svg viewBox="0 0 W H" xmlns="http://www.w3.org/2000/svg"> ... </svg> \`\`\`.
    - Never include white background cards (<rect width="100%" height="100%" fill="#ffffff"/>). Background must remain transparent.
    - All rails and vertical rungs must form closed, complete circuits with continuous orthogonal wiring.
    - Resistors must connect solidly from top rail to bottom rail with zero gaps.
    - Use font-family="system-ui, -apple-system, sans-serif" and plain text Unicode characters (e.g. "8 Ω", "100 V", "12 Ω").
- For Venn Diagrams: Universal rectangle with clean overlapping circles and labeled sets (U, A, B, C).

4. CHEMISTRY EQUATIONS & REACTION MECHANISMS:
- Reconstruct all chemical formulas, stoichiometry, ionic charges, and reactions verbatim:
  - Molecular formulas with subscripts: H_2O, H_2SO_4, CaCO_3, KMnO_4, C_6H_{12}O_6
  - Ions & oxidation states with superscripts: H^+, Na^+, Ca^{2+}, Fe^{3+}, SO_4^{2-}, OH^-, e^-
  - Reaction arrows: forward reaction (\\rightarrow), equilibrium (\\rightleftharpoons), resonance (\\leftrightarrow)
  - States & indicators: gas evolved (\\uparrow or (g)), precipitate (\\downarrow or (s)), (aq), (l)
  - Reaction conditions over arrows: \\xrightarrow{\\Delta} (heat), \\xrightarrow{\\text{catalyst}}
  - Isotopes: ^{14}_6 C, ^{235}_{92}U

5. MATRICES & DETERMINANTS (ANY ORDER: 2x2, 3x3, 4x4, NxM):
- Reconstruct all matrices and determinants of ANY dimension verbatim using standard LaTeX matrix notation:
  - Square bracket matrix: \\begin{bmatrix} a_1 & b_1 & c_1 \\\\ a_2 & b_2 & c_2 \\\\ a_3 & b_3 & c_3 \\end{bmatrix}
  - Parenthesis matrix: \\begin{pmatrix} ... \\end{pmatrix}
  - Determinants: \\begin{vmatrix} ... \\end{vmatrix}
  - Double-bar norm matrix: \\begin{Vmatrix} ... \\end{Vmatrix}
- Always separate columns with & and rows with \\\\. Preserve every single row and column without collapsing entries.

6. SET THEORY, NUMBER SYSTEMS & BLACKBOARD BOLD (MANDATORY):
- Number systems & Sets: ALWAYS use authentic standard LaTeX inside $...$:
  - Real numbers: \\mathbb{R} (e.g. $(x \\in \\mathbb{R})$, $(a, b, c \\in \\mathbb{R})$). NEVER write bare "mathbbR" or "mathbf{R}"!
  - Complex numbers: \\mathbb{C} (e.g. $(z \\in \\mathbb{C})$)
  - Integers: \\mathbb{Z}, Natural numbers: \\mathbb{N}, Rational numbers: \\mathbb{Q}, Primes: \\mathbb{P}
  - Universal set: $U$ (or \\mathbb{U}), Empty set: \\emptyset ($\\emptyset$).
- Powers and fractional exponents:
  - ALWAYS enclose fractional exponents in braces: $\\alpha^{\\frac{3}{2}}$, $\\beta^{\\frac{3}{2}}$, $\\alpha\\beta^{-\\frac{3}{2}}$, $\\alpha^{\\frac{1}{2}}\\beta$. NEVER write unbraced exponents like "\\alpha^3/2" or "\\alpha^ 3/2".
- Greek variables and angle measurements:
  - ALWAYS backslash Greek letters: \\theta_x, \\theta_z, \\theta_\\gamma, \\alpha, \\beta, \\lambda, \\omega. NEVER write unbackslashed "theta_z".
  - Degree symbols: $65^\\circ$, $40^\\circ$. NEVER write "65^circ".
- Set operations:
  - Set difference / relative complement: ALWAYS use vertical set difference \\setminus (e.g. $A \\setminus B$, $A \\setminus (B \\setminus C)$). NEVER write the bare English word "setminus" or "set minus"!
  - Symmetric difference: ALWAYS use circled plus \\oplus (e.g. $A \\oplus B$, $A \\oplus (B \\oplus C)$). NEVER write the bare word "oplus"!
  - Union & Intersection: ALWAYS use \\cup ($A \\cup B$) and \\cap ($A \\cap B$).
  - Set Complements: ALWAYS use \\overline{A} (or $A'$). NEVER write bare "overlineA"!
  - Subsets & membership: \\subset ($\\subset$), \\subseteq ($\\subseteq$), \\in ($\\in$), \\notin ($\\notin$).
  - Logical statements: \\therefore ($\\therefore$), \\because ($\\because$), \\implies ($\\implies$), \\iff ($\\iff$).

7. VENN DIAGRAMS & LOGICAL/GEOMETRIC FIGURES (MANDATORY - NO EM-DASHES, NO INCLUDGRAPHICS):
- If the document contains Venn diagrams or requests "Using Venn diagram, prove that...":
  - UNDER NO CIRCUMSTANCES should you output \\includegraphics, image_part_... tags, ASCII boxes, or em-dash (---) approximations!
  - Transcribe the mathematical expressions clearly (e.g. "Figure: $B \\setminus C$", "Figure: $A \\setminus (B \\setminus C)$", "Figure: $(A \\setminus B) \\cup (A \\cap B \\cap C)$").
  - If generating diagrams, output clean vector <svg>...</svg> blocks enclosed inside \`\`\`svg ... \`\`\` code blocks with Universal set $U$, labeled circles ($A, B, C$), and shaded regions.

8. CRITICAL WORD AND EQUATION SPACING:
- Always preserve spaces between regular English words and formulas!
  - For example, write "If $A = ...$ find the Eigen values of $A^3 + 5A + 8I$." NEVER fuse words like "If$A$" or "of$A^3$" or ")find".
  - Write "variable $X$ follows", "function $f(z)$", "along $y = x^2$", "matrix $A$".

6. TABLES & DATA SHEETS:
- Format all tables using standard Markdown table syntax with a header row, separator row, and data rows:
  | Column 1 | Column 2 | Column 3 |
  |---|---|---|
  | Cell 1 | Cell 2 | Cell 3 |
- Never convert a table into loose unformatted text.

7. QUESTION BANK & EXAM PAPER STRUCTURE:
- If handwriting is present, transcribe it accurately without omitting steps.
- Preserve all Question numbers verbatim (e.g. "Q.1", "Question 1:", "1.", "2(a)", "Problem 4:").
- Preserve marks/weightage indicators (e.g. "[4 Marks]", "[5 M]").
- For multiple-choice questions, keep each option on its own line: (A), (B), (C), (D).
- Format document sections with Markdown headers (# for Document Title, ## for Sections, ### for Questions).`;
}

export async function POST(req: NextRequest) {
  try {
    // Verify Admin Authorization: Document Converter API is strictly restricted to Administrators
    const token = req.cookies.get(COOKIE_NAME)?.value;
    const user = token ? await verifySessionToken(token) : null;
    if (!user || user.role !== "admin") {
      return NextResponse.json(
        { error: "Administrative privileges required. Document Converter is restricted to administrators." },
        { status: 403 }
      );
    }

    // Check if request is JSON (e.g. for docx assembly)
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const jsonBody = await req.json();
      if (jsonBody.mode === "assemble") {
        const title = (jsonBody.title || "Document").trim();
        const sections: Array<{ pageRange?: string; text: string }> = jsonBody.sections || [];
        const fullText = (jsonBody.text || "").trim();

        const textToProcess = sections.length > 0 
          ? sections.map((s) => s.text).join("\n\n")
          : fullText;

        if (!textToProcess.trim()) {
          return NextResponse.json({ error: "No text content provided for assembly." }, { status: 400 });
        }

        const assembleTarget = (jsonBody.targetFormat || "docx").toLowerCase();
        const pptTemplate = ((jsonBody.pptTemplate as string) || "codebits").toLowerCase() === "sonam" ? "sonam" : "codebits";

        // PPTX Assembly (PowerPoint Slides • 1 Question per Slide on Template)
        if (assembleTarget === "pptx" || assembleTarget === "ppt" || assembleTarget === ".pptx") {
          const pptxBuffer = await buildPptxPresentation(textToProcess, title, pptTemplate);
          const downloadName = `${title}.pptx`;
          return new Response(pptxBuffer as any, {
            status: 200,
            headers: {
              "Content-Type":
                "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              "Content-Disposition": `attachment; filename="${encodeURIComponent(downloadName)}"`,
              "Content-Length": pptxBuffer.length.toString(),
            },
          });
        }

        const docElements = await buildDocumentElements(textToProcess, title);

        const doc = new Document({
          sections: [
            {
              properties: {
                page: {
                  margin: {
                    top: 1440,
                    bottom: 1440,
                    left: 1440,
                    right: 1440,
                  },
                },
              },
              children: docElements,
            },
          ],
        });

        const docxBuffer = await Packer.toBuffer(doc);
        const downloadName = `${title}.docx`;

        return new Response(docxBuffer as any, {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "Content-Disposition": `attachment; filename="${encodeURIComponent(downloadName)}"`,
            "Content-Length": docxBuffer.length.toString(),
          },
        });
      }
    }

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const targetFormat = (formData.get("targetFormat") as string || "").toLowerCase();
    const pptTemplate = ((formData.get("pptTemplate") as string) || "codebits").toLowerCase() === "sonam" ? "sonam" : "codebits";
    const mode = (formData.get("mode") as string || "").toLowerCase();
    const chunkIndex = formData.get("chunkIndex") as string | null;
    const pageRange = formData.get("pageRange") as string | null;

    if (!file) {
      return NextResponse.json({ error: "No file was uploaded." }, { status: 400 });
    }

    const originalName = file.name;
    const baseName = originalName.substring(0, originalName.lastIndexOf(".")) || originalName;
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const isImage =
      file.type.startsWith("image/") ||
      /\.(png|jpe?g|webp|bmp|gif|tiff)$/i.test(originalName);

    const getImageMimeType = (filename: string, fileType?: string): string => {
      if (fileType && fileType.startsWith("image/")) return fileType;
      const lower = filename.toLowerCase();
      if (lower.endsWith(".png")) return "image/png";
      if (lower.endsWith(".webp")) return "image/webp";
      if (lower.endsWith(".gif")) return "image/gif";
      if (lower.endsWith(".bmp")) return "image/bmp";
      return "image/jpeg";
    };

    // ==========================================
    // 1. CHUNK / IMAGE EXTRACTION (Micro-batch mode)
    // ==========================================
    if (mode === "extract") {
      let extractedText = "";

      try {
        let bufferToProcess = buffer;
        let mimeType = isImage ? getImageMimeType(originalName, file.type) : "application/pdf";

        // Pre-optimize large images before sending to AI Vision to speed up response and avoid timeouts
        if (isImage && buffer.length > 500 * 1024) {
          try {
            bufferToProcess = await sharp(buffer)
              .resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
              .jpeg({ quality: 85 })
              .toBuffer();
            mimeType = "image/jpeg";
          } catch (sharpErr) {
            console.warn("Sharp image optimization skipped:", sharpErr);
          }
        }

        const base64 = bufferToProcess.toString("base64");
        const promptText = getAcademicReconstructionPrompt({ isImage, rangeLabel: pageRange || undefined });

        const aiResult = await generateContentWithFailover({
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: base64,
                  },
                },
                {
                  text: promptText,
                },
              ],
            },
          ],
          config: {
            systemInstruction: VERBATIM_SYSTEM_INSTRUCTION,
            temperature: 0.2,
          },
        });

        if (aiResult?.text && aiResult.text.trim().length > 0) {
          extractedText = stripAiGeneratedSolutions(aiResult.text.trim());
          if (isImage) {
            extractedText = await processDiagramBoundingBoxes(extractedText, bufferToProcess);
          }
        }
      } catch (aiErr: any) {
        console.warn("AI chunk extraction failed, attempting fallback:", aiErr?.message || aiErr);
      }

      if (!extractedText.trim() && !isImage) {
        const fallbackText = extractRawTextFromPdfBuffer(buffer);
        if (fallbackText.trim()) {
          extractedText = fallbackText;
        }
      }

      return NextResponse.json({
        success: true,
        text: extractedText,
        chunkIndex: chunkIndex !== null ? parseInt(chunkIndex, 10) : undefined,
        pageRange: pageRange || undefined,
      });
    }

    // ==========================================
    // 2. IMAGE TO DOCX / PPTX (AI Optical Math & Handwriting)
    // ==========================================
    if (
      isImage &&
      (targetFormat === "docx" ||
        targetFormat === ".docx" ||
        targetFormat === "pptx" ||
        targetFormat === ".pptx" ||
        targetFormat === "ppt" ||
        !targetFormat ||
        targetFormat === "doc")
    ) {
      let extractedText = "";
      let aiErrorMessage = "";

      try {
        let bufferToProcess = buffer;
        let mimeType = getImageMimeType(originalName, file.type);

        // Normalize orientation & pre-optimize images before sending to AI Vision
        if (buffer.length > 500 * 1024 || mimeType === "image/bmp" || originalName.toLowerCase().endsWith(".bmp")) {
          try {
            bufferToProcess = await sharp(buffer)
              .rotate()
              .resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
              .jpeg({ quality: 88 })
              .toBuffer();
            mimeType = "image/jpeg";
          } catch (sharpErr) {
            console.warn("Sharp image pre-optimization skipped:", sharpErr);
          }
        }

        const base64 = bufferToProcess.toString("base64");
        const aiResult = await generateContentWithFailover({
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: base64,
                  },
                },
                {
                  text: getAcademicReconstructionPrompt({ isImage: true }),
                },
              ],
            },
          ],
          config: {
            systemInstruction: VERBATIM_SYSTEM_INSTRUCTION,
            temperature: 0.2,
          },
        });

        if (aiResult?.text && aiResult.text.trim().length > 0) {
          extractedText = stripAiGeneratedSolutions(aiResult.text.trim());
          extractedText = await processDiagramBoundingBoxes(extractedText, bufferToProcess);
        }
      } catch (aiErr: any) {
        console.error("AI Image-to-DOCX extraction failed:", aiErr);
        aiErrorMessage = aiErr?.message || "AI Vision transcription failed.";
      }

      if (!extractedText.trim()) {
        return NextResponse.json(
          {
            error:
              aiErrorMessage ||
              "Could not extract legible text or equations from this image. Please ensure the image is clear and well-lit.",
          },
          { status: 422 }
        );
      }

      // PPTX Output: PowerPoint Slide per Question with Branded Slide Template & Yellow Text
      if (targetFormat === "pptx" || targetFormat === ".pptx" || targetFormat === "ppt") {
        const pptxBuffer = await buildPptxPresentation(extractedText, baseName, pptTemplate);
        const downloadName = `${baseName}.pptx`;
        return new Response(pptxBuffer as any, {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "Content-Disposition": `attachment; filename="${encodeURIComponent(downloadName)}"`,
            "Content-Length": pptxBuffer.length.toString(),
          },
        });
      }

      // Build formatted Word (.docx) document with native Math equations, Matrices, and Tables
      const docElements = await buildDocumentElements(extractedText, baseName);

      // Embed the source image directly only if no diagram was already embedded
      const alreadyHasDiagram = extractedText.includes("[DIAGRAM_IMAGE:") || extractedText.includes("<svg");
      if (!alreadyHasDiagram) {
        try {
          let embedBuffer = buffer;
          let imgType: "jpg" | "png" | "gif" | "bmp" = "jpg";

          try {
            embedBuffer = await sharp(buffer)
              .resize({ width: 1000, height: 700, fit: "inside", withoutEnlargement: true })
              .jpeg({ quality: 85 })
              .toBuffer();
            imgType = "jpg";
          } catch {
            const ext = (originalName.split(".").pop() || "").toLowerCase();
            imgType = ext === "png" ? "png" : ext === "gif" ? "gif" : ext === "bmp" ? "bmp" : "jpg";
          }

          const imageParagraph = new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 240, after: 120 },
            children: [
              new ImageRun({
                data: embedBuffer,
                type: imgType,
                transformation: {
                  width: 520,
                  height: 320,
                },
              }),
            ],
          });
          const captionParagraph = new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 240 },
            children: [
              new TextRun({
                text: "Figure: Source Reference & Schematic Diagram",
                italics: true,
                size: 18,
                color: "666666",
              }),
            ],
          });
          // Place the source reference image right below the question header so it looks like an authentic exam sheet
          if (docElements.length > 2) {
            docElements.splice(2, 0, imageParagraph, captionParagraph);
          } else if (docElements.length > 1) {
            docElements.splice(1, 0, imageParagraph, captionParagraph);
          } else {
            docElements.push(imageParagraph, captionParagraph);
          }
        } catch (imgErr) {
          console.warn("Could not embed image into docx:", imgErr);
        }
      }

      const doc = new Document({
        sections: [
          {
            properties: {
              page: {
                margin: {
                  top: 1440,
                  bottom: 1440,
                  left: 1440,
                  right: 1440,
                },
              },
            },
            children: docElements,
          },
        ],
      });

      const docxBuffer = await Packer.toBuffer(doc);
      const downloadName = `${baseName}.docx`;

      return new Response(docxBuffer as any, {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="${encodeURIComponent(downloadName)}"`,
          "Content-Length": docxBuffer.length.toString(),
        },
      });
    }

    // ==========================================
    // 3. IMAGE TO PDF
    // ==========================================
    if (isImage && (targetFormat === "pdf" || targetFormat === ".pdf")) {
      const pdf = new jsPDF({
        unit: "mm",
        format: "a4",
        orientation: "portrait",
      });

      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 15;
      const availableWidth = pageWidth - margin * 2;
      const availableHeight = pageHeight - margin * 2;

      const base64 = buffer.toString("base64");
      const imgFormat = originalName.toLowerCase().endsWith(".png") ? "PNG" : "JPEG";

      try {
        pdf.addImage(
          `data:image/${imgFormat.toLowerCase()};base64,${base64}`,
          imgFormat,
          margin,
          margin,
          availableWidth,
          availableHeight,
          undefined,
          "FAST"
        );
      } catch {
        // Fallback simple image add
        pdf.addImage(base64, imgFormat, margin, margin, availableWidth, availableHeight);
      }

      const pdfArrayBuffer = pdf.output("arraybuffer");
      const pdfBuffer = Buffer.from(pdfArrayBuffer);
      const downloadName = `${baseName}.pdf`;

      return new Response(pdfBuffer as any, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${encodeURIComponent(downloadName)}"`,
          "Content-Length": pdfBuffer.length.toString(),
        },
      });
    }

    // ==========================================
    // 4. PDF TO DOCX (High-Fidelity AI + Fallback)
    // ==========================================
    if (
      targetFormat === "docx" ||
      targetFormat === ".docx" ||
      (originalName.toLowerCase().endsWith(".pdf") && targetFormat !== "pdf")
    ) {
      let extractedText = "";

      // Step A: Attempt high-fidelity Gemini AI OCR & Layout extraction
      // Handles scanned PDFs, photos of exam papers, formulas, tables, and digital PDFs effortlessly!
      try {
        const base64 = buffer.toString("base64");
        const aiResult = await generateContentWithFailover({
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType: "application/pdf",
                    data: base64,
                  },
                },
                {
                  text: getAcademicReconstructionPrompt({ isImage: false }),
                },
              ],
            },
          ],
          config: {
            systemInstruction: VERBATIM_SYSTEM_INSTRUCTION,
            temperature: 0.2,
          },
        });

        if (aiResult?.text && aiResult.text.trim().length > 0) {
          extractedText = stripAiGeneratedSolutions(aiResult.text.trim());
        }
      } catch (aiErr: any) {
        console.warn("AI PDF extraction failed, falling back to local text extraction:", aiErr?.message || aiErr);
      }

      // Step B: If AI extraction was empty, try raw stream extraction
      if (!extractedText.trim()) {
        const fallbackText = extractRawTextFromPdfBuffer(buffer);
        if (fallbackText.trim()) {
          extractedText = fallbackText;
        }
      }

      if (!extractedText.trim()) {
        return NextResponse.json(
          {
            error:
              "Could not extract text from this PDF. Please ensure the file is not password-protected or completely blank.",
          },
          { status: 422 }
        );
      }

      // PPTX Output from PDF: PowerPoint Slide per Question with Branded Slide Template & Yellow Text
      if (targetFormat === "pptx" || targetFormat === ".pptx" || targetFormat === "ppt") {
        const pptxBuffer = await buildPptxPresentation(extractedText, baseName, pptTemplate);
        const downloadName = `${baseName}.pptx`;
        return new Response(pptxBuffer as any, {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "Content-Disposition": `attachment; filename="${encodeURIComponent(downloadName)}"`,
            "Content-Length": pptxBuffer.length.toString(),
          },
        });
      }

      // Step C: Build formatted Word (.docx) document with native Math equations, Matrices, and Tables
      const docElements = await buildDocumentElements(extractedText, baseName);

      const doc = new Document({
        sections: [
          {
            properties: {
              page: {
                margin: {
                  top: 1440, // 1 inch
                  bottom: 1440,
                  left: 1440,
                  right: 1440,
                },
              },
            },
            children: docElements,
          },
        ],
      });

      const docxBuffer = await Packer.toBuffer(doc);
      const downloadName = `${baseName}.docx`;

      return new Response(docxBuffer as any, {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="${encodeURIComponent(downloadName)}"`,
          "Content-Length": docxBuffer.length.toString(),
        },
      });
    }

    // ==========================================
    // 2. DOCX TO PDF
    // ==========================================
    if (
      targetFormat === "pdf" ||
      targetFormat === ".pdf" ||
      (originalName.toLowerCase().endsWith(".docx") && targetFormat !== "docx")
    ) {
      let rawText = "";

      try {
        const result = await mammoth.extractRawText({ buffer });
        rawText = result.value || "";
      } catch (err: any) {
        console.error("DOCX Parsing error:", err);
        return NextResponse.json(
          { error: "Could not read Word document. Please ensure the file is a valid .docx." },
          { status: 422 }
        );
      }

      if (!rawText.trim()) {
        return NextResponse.json(
          { error: "The provided Word document appears to be empty." },
          { status: 422 }
        );
      }

      // Generate clean PDF with jsPDF
      const pdf = new jsPDF({
        unit: "mm",
        format: "a4",
        orientation: "portrait",
      });

      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 20;
      const contentWidth = pageWidth - margin * 2;
      let cursorY = margin;

      // Header Title
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(18);
      pdf.setTextColor(24, 24, 27);
      pdf.text(baseName, margin, cursorY);
      cursorY += 10;

      // Divider Line
      pdf.setDrawColor(220, 220, 220);
      pdf.line(margin, cursorY, pageWidth - margin, cursorY);
      cursorY += 8;

      const lines = rawText.split(/\r?\n/).map((l) => l.trim());

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(11);
      pdf.setTextColor(40, 40, 40);

      const lineHeight = 6;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (!line) {
          cursorY += 4;
          continue;
        }

        const isHeading =
          line.length < 60 &&
          (line.toUpperCase() === line ||
            /^(chapter|section|part|question|q\.\s*\d+|module)\b/i.test(line));

        if (isHeading) {
          cursorY += 4;
          if (cursorY + 12 > pageHeight - margin) {
            pdf.addPage();
            cursorY = margin;
          }

          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(13);
          pdf.setTextColor(16, 185, 129); // CodeBits emerald
          pdf.text(line, margin, cursorY);
          cursorY += 7;

          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(11);
          pdf.setTextColor(40, 40, 40);
        } else {
          const wrapped = pdf.splitTextToSize(line, contentWidth);
          for (const wrappedLine of wrapped) {
            if (cursorY + lineHeight > pageHeight - margin) {
              pdf.addPage();
              cursorY = margin;
            }
            pdf.text(wrappedLine, margin, cursorY);
            cursorY += lineHeight;
          }
          cursorY += 2;
        }
      }

      // Add page numbering on all pages
      const totalPages = pdf.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        pdf.setPage(p);
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(9);
        pdf.setTextColor(140, 140, 140);
        pdf.text(
          `Page ${p} of ${totalPages} · Converted by CodeBits`,
          margin,
          pageHeight - 10
        );
      }

      const pdfArrayBuffer = pdf.output("arraybuffer");
      const pdfBuffer = Buffer.from(pdfArrayBuffer);
      const downloadName = `${baseName}.pdf`;

      return new Response(pdfBuffer as any, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${encodeURIComponent(downloadName)}"`,
          "Content-Length": pdfBuffer.length.toString(),
        },
      });
    }

    return NextResponse.json(
      { error: "Unsupported conversion. Supported conversions: .pdf to .docx and .docx to .pdf." },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("Conversion route error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to convert document." },
      { status: 500 }
    );
  }
}
