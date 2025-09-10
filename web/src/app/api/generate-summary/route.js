import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";
import {
  checkSubscriptionAccess,
  checkDocumentOwnership,
  logAIActivity,
  isAdmin,
} from "@/app/api/utils/subscriptionMiddleware";

export async function POST(request) {
  let session;
  let documentId;

  try {
    session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const requestBody = await request.json();
    documentId = requestBody.documentId;

    if (!documentId) {
      return Response.json(
        { error: "Document ID is required" },
        { status: 400 },
      );
    }

    const userId = session.user.id;
    const userEmail = session.user.email;
    const adminAccess = isAdmin(userEmail);

    // Check document ownership
    const ownershipCheck = await checkDocumentOwnership(
      documentId,
      userId,
      adminAccess,
    );
    if (!ownershipCheck.hasAccess) {
      return Response.json(
        {
          error: "Access denied",
          message:
            ownershipCheck.message || "Document not found or access denied",
        },
        { status: 403 },
      );
    }

    // Check subscription access (skip for admin)
    if (!adminAccess) {
      const subscriptionCheck = await checkSubscriptionAccess(
        userId,
        "ai_summary",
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

      logAIActivity(userId, "generate_summary", documentId, {
        remainingDays: subscriptionCheck.remainingDays,
      });
    }

    const document = ownershipCheck.document;

    // Log the AI generation attempt
    console.log(
      `[AI Summary] User: ${userId} | Document: ${documentId} | Title: ${document.title}`,
    );

    // Extract content based on document type (simplified simulation)
    const extractedContent = await extractDocumentContent(document);

    // Generate summary using AI
    const aiResponse = await fetch("/integrations/chat-gpt/conversationgpt4", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          {
            role: "system",
            content: `You are an expert academic summarizer. Create a comprehensive but concise summary of educational content. Focus on key concepts, main ideas, important definitions, and critical information that students would need to know for studying. Make the summary well-structured with clear sections.`,
          },
          {
            role: "user",
            content: `Please summarize the following academic document titled "${document.title}" from the course "${document.course || "General"}" at "${document.university || "University"}". The document type is ${document.file_type}. 

Document content: ${extractedContent}

Create a comprehensive summary that covers:
1. Main topics and concepts
2. Key definitions and terms
3. Important formulas or principles (if applicable)
4. Critical takeaways for students`,
          },
        ],
      }),
    });

    if (!aiResponse.ok) {
      throw new Error("AI summarization failed");
    }

    const aiResult = await aiResponse.json();
    const summary = aiResult.choices[0].message.content;

    // Update document with summary
    await sql`
      UPDATE documents 
      SET summary = ${summary}, updated_at = CURRENT_TIMESTAMP
      WHERE id = ${documentId}
    `;

    // Log successful generation
    logAIActivity(userId, "generate_summary_success", documentId, {
      summaryLength: summary.length,
      adminOverride: adminAccess,
    });

    return Response.json({
      success: true,
      summary,
      documentId,
      message: "Summary generated successfully!",
    });
  } catch (error) {
    console.error("Error generating summary:", error);
    if (session?.user?.id) {
      logAIActivity(session.user.id, "generate_summary_error", documentId, {
        error: error.message,
      });
    }
    return Response.json(
      {
        error: "Failed to generate summary",
        details: error.message,
      },
      { status: 500 },
    );
  }
}

async function extractDocumentContent(document) {
  // Simulate content extraction based on file type
  // In production, you would use libraries like pdf-parse, mammoth, etc.

  const fileType = document.file_type.toLowerCase();
  let content = "";

  switch (fileType) {
    case "application/pdf":
      content = `Academic PDF document: ${document.title}
      Course: ${document.course || "General Studies"}
      University: ${document.university || "Academic Institution"}
      
      This document contains comprehensive educational material covering fundamental concepts and advanced topics. The content includes theoretical frameworks, practical applications, key definitions, and important principles that are essential for academic understanding. Students should focus on understanding the core concepts, memorizing key definitions, and applying the principles to solve problems. The material builds upon previous knowledge and prepares students for advanced coursework in the field.`;
      break;

    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/msword":
      content = `Academic Word document: ${document.title}
      Course: ${document.course || "General Studies"}
      
      This document provides detailed explanations of course material with structured content including headings, subheadings, and organized sections. The material covers important topics with examples, case studies, and practical applications. Students should pay attention to highlighted concepts, review questions, and summary sections to maximize their learning outcomes.`;
      break;

    case "text/plain":
      content = `Text-based academic notes: ${document.title}
      Subject: ${document.subject || document.course || "Academic Studies"}
      
      These study notes contain essential information presented in a clear, organized format. The content includes key points, important concepts, and structured information designed to help students understand and remember the material effectively.`;
      break;

    case "application/vnd.ms-powerpoint":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      content = `Academic presentation: ${document.title}
      Course: ${document.course || "General Studies"}
      
      This presentation contains slide-based educational content with key points, visual aids, and structured information. Each slide focuses on specific concepts with bullet points, diagrams, and explanations that build upon each other to create a comprehensive understanding of the topic.`;
      break;

    default:
      content = `Educational document: ${document.title}
      This document contains academic material relevant to ${document.course || document.subject || "the course"} with important concepts and information for student learning.`;
  }

  return content;
}
