import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";
import { upload } from "@/app/api/utils/upload";
import {
  checkSubscriptionAccess,
  logAIActivity,
} from "@/app/api/utils/subscriptionMiddleware";

export async function POST(request) {
  let session;
  let formData;

  try {
    session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;

    // Check subscription access for document uploads
    const subscriptionCheck = await checkSubscriptionAccess(
      userId,
      "document_upload",
    );
    if (!subscriptionCheck.hasAccess) {
      return Response.json(
        {
          error: "Subscription required",
          message: subscriptionCheck.message,
          subscription: subscriptionCheck.subscription,
        },
        { status: 402 },
      );
    }

    formData = await request.formData();
    const file = formData.get("file");
    const title = formData.get("title");
    const course = formData.get("course");
    const university = formData.get("university");
    const subject = formData.get("subject");

    if (!file || !title) {
      return Response.json(
        { error: "File and title are required" },
        { status: 400 },
      );
    }

    // Validate file type and size
    const allowedTypes = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/msword",
      "text/plain",
      "application/vnd.ms-powerpoint",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ];
    const maxSize = 50 * 1024 * 1024; // 50MB

    if (!allowedTypes.includes(file.type)) {
      return Response.json(
        {
          error:
            "Invalid file type. Please upload PDF, Word, PowerPoint, or Text files.",
        },
        { status: 400 },
      );
    }

    if (file.size > maxSize) {
      return Response.json(
        { error: "File size too large. Maximum size is 50MB." },
        { status: 400 },
      );
    }

    // Log the upload attempt
    console.log(
      `[Document Upload] User: ${userId} | File: ${file.name} | Size: ${file.size} | Type: ${file.type}`,
    );

    // Upload file using the upload utility
    const uploadResult = await upload(file);

    if (!uploadResult.success) {
      logAIActivity(userId, "document_upload_error", null, {
        error: "File upload failed",
        filename: file.name,
      });
      return Response.json({ error: "Failed to upload file" }, { status: 500 });
    }

    // Save document metadata to database
    const documentResult = await sql`
      INSERT INTO documents (
        user_id, 
        title, 
        course,
        university,
        filename, 
        file_type, 
        file_size, 
        file_url,
        subject
      )
      VALUES (
        ${session.user.id}, 
        ${title}, 
        ${course || null},
        ${university || null},
        ${file.name}, 
        ${file.type}, 
        ${file.size}, 
        ${uploadResult.url},
        ${subject || null}
      )
      RETURNING *
    `;

    const document = documentResult[0];

    // Update user stats
    await sql`
      INSERT INTO user_stats (user_id, total_documents)
      VALUES (${session.user.id}, 1)
      ON CONFLICT (user_id) 
      DO UPDATE SET 
        total_documents = user_stats.total_documents + 1,
        last_activity_date = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
    `;

    // Log successful upload
    logAIActivity(userId, "document_upload_success", document.id, {
      filename: file.name,
      fileType: file.type,
      fileSize: file.size,
      course: course || "Not specified",
      university: university || "Not specified",
      remainingDays: subscriptionCheck.remainingDays,
    });

    return Response.json({
      success: true,
      document: {
        id: document.id,
        title: document.title,
        course: document.course,
        university: document.university,
        filename: document.filename,
        file_type: document.file_type,
        file_size: document.file_size,
        created_at: document.created_at,
      },
      message: "Document uploaded successfully!",
    });
  } catch (error) {
    console.error("Error uploading document:", error);
    if (session?.user?.id) {
      logAIActivity(session.user.id, "document_upload_error", null, {
        error: error.message,
        filename: formData?.get("file")?.name || "Unknown",
      });
    }
    return Response.json(
      {
        error: "Failed to upload document",
        details: error.message,
      },
      { status: 500 },
    );
  }
}
