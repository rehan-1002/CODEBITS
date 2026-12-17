import React from "react";
import { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isValidObjectId } from "mongoose";
import { ProtectedCanvasViewer } from "@/components/drm/ProtectedCanvasViewer";
import { verifySessionToken, COOKIE_NAME } from "@/lib/auth-server";
import { connectToDatabase } from "@/lib/db";
import { ResourceModel } from "@/models/Resource";
import { QuestionPaperModel, formatQuestionPaperMetadata } from "@/models/QuestionPaper";
import { EntrancePaperModel } from "@/models/EntrancePaper";

interface ViewerPageProps {
  params: Promise<{
    id: string;
  }>;
}

export async function generateMetadata({ params }: ViewerPageProps): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Protected Document Viewer [${id}] | CodeBits`,
    description: "Authenticated protected canvas document reading environment with dynamic forensic watermark.",
  };
}

export default async function ViewerPage({ params }: ViewerPageProps) {
  const { id } = await params;

  // 1. Strict Authentication Gate: User MUST be logged in to view/study PDFs
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;

  if (!token) {
    redirect(`/login?redirect=${encodeURIComponent(`/viewer/${id}`)}`);
  }

  const user = await verifySessionToken(token);
  if (!user) {
    redirect(`/login?redirect=${encodeURIComponent(`/viewer/${id}`)}`);
  }

  // 2. Fetch document record from MongoDB Atlas
  let resource: {
    id: string;
    title: string;
    subject?: string;
    scheme?: string;
    category?: string;
    file_url: string;
  } | null = null;

  try {
    await connectToDatabase();
    if (isValidObjectId(id)) {
      const dbDoc = await ResourceModel.findById(id).lean();

      if (dbDoc && (dbDoc.status === 'approved' || user.role === 'admin')) {
        await ResourceModel.updateOne({ _id: id }, { $inc: { view_count: 1 } });
        resource = {
          id: dbDoc._id.toString(),
          title: dbDoc.title,
          subject: dbDoc.subject,
          scheme: dbDoc.scheme,
          category: dbDoc.category,
          file_url: dbDoc.file_url || `/api/resources/${id}/file`,
        };
      } else if (!dbDoc) {
        const qp = await QuestionPaperModel.findByIdAndUpdate(
          id,
          { $inc: { view_count: 1 } },
          { returnDocument: 'after' }
        ).lean();

        if (qp) {
          const meta = formatQuestionPaperMetadata(qp);
          resource = {
            id: qp._id.toString(),
            title: meta.title,
            subject: meta.subject,
            scheme: meta.scheme,
            category: 'pyq',
            file_url: `/api/resources/${id}/file`,
          };
        } else {
          const ep = await EntrancePaperModel.findByIdAndUpdate(
            id,
            { $inc: { view_count: 1 } },
            { returnDocument: 'after' }
          ).lean();

          if (ep) {
            resource = {
              id: ep._id.toString(),
              title: ep.title,
              subject: `${ep.examType} - ${ep.subject}`,
              scheme: `${ep.examType} ${ep.year}`,
              category: 'entrance_pyq',
              file_url: `/api/resources/${id}/file`,
            };
          }
        }
      }
    }
  } catch (err) {
    console.error("Error fetching resource from database:", err);
  }

  return (
    <div className="w-full min-h-screen">
      <ProtectedCanvasViewer
        documentId={id}
        fileUrl={resource?.file_url || `/api/resources/${id}/file`}
        documentTitle={resource?.title || "Mumbai University Engineering Document"}
        subject={resource?.subject || "Mumbai University Engineering"}
        scheme={resource?.scheme || "Mumbai University Engineering"}
        studentName={user.full_name.toUpperCase()}
        studentPhone={user.phone ? `+91 ${user.phone}` : undefined}
        category={resource?.category}
      />
    </div>
  );
}
