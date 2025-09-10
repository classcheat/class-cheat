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
    const count = Math.min(Math.max(requestBody.count || 15, 5), 50); // 5-50 flashcards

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
        "ai_flashcards",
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

      logAIActivity(userId, "generate_flashcards", documentId, {
        remainingDays: subscriptionCheck.remainingDays,
        requestedCount: count,
      });
    }

    const document = ownershipCheck.document;

    // Log the AI generation attempt
    console.log(
      `[AI Flashcards] User: ${userId} | Document: ${documentId} | Count: ${count}`,
    );

    // Extract content based on document type
    const extractedContent = await extractDocumentContent(document);

    // Generate flashcards using AI
    const aiResponse = await fetch("/integrations/chat-gpt/conversationgpt4", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          {
            role: "system",
            content: `You are an expert educational content creator specializing in flashcard generation. Create high-quality question-answer pairs that help students learn and memorize key concepts. Each flashcard should have a clear, concise question on the front and a comprehensive but focused answer on the back. Focus on important concepts, definitions, formulas, facts, and applications.`,
          },
          {
            role: "user",
            content: `Generate ${count} educational flashcards from the following academic document:
            
Title: ${document.title}
Course: ${document.course || "General Studies"}
University: ${document.university || "Academic Institution"}

Document content: ${extractedContent}

Create flashcards that cover:
- Key definitions and terminology
- Important concepts and principles  
- Facts and data points
- Formulas or procedures (if applicable)
- Applications and examples

Make sure each question is clear and each answer is complete but concise.`,
          },
        ],
        json_schema: {
          name: "flashcard_generation",
          schema: {
            type: "object",
            properties: {
              flashcards: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    question: { type: "string" },
                    answer: { type: "string" },
                  },
                  required: ["question", "answer"],
                  additionalProperties: false,
                },
              },
            },
            required: ["flashcards"],
            additionalProperties: false,
          },
        },
      }),
    });

    if (!aiResponse.ok) {
      throw new Error("AI flashcard generation failed");
    }

    const aiResult = await aiResponse.json();
    const generatedContent = JSON.parse(aiResult.choices[0].message.content);

    // Insert flashcards into the database
    const flashcardPromises = generatedContent.flashcards.map(
      (flashcard) =>
        sql`
        INSERT INTO flashcards_qa (user_id, document_id, question, answer, learned)
        VALUES (${session.user.id}, ${documentId}, ${flashcard.question}, ${flashcard.answer}, false)
        RETURNING *
      `,
    );

    const insertedFlashcards = await Promise.all(flashcardPromises);
    const flashcards = insertedFlashcards.map((result) => result[0]);

    // Update user stats
    await sql`
      INSERT INTO user_stats (user_id, total_flashcard_sets)
      VALUES (${session.user.id}, 1)
      ON CONFLICT (user_id) 
      DO UPDATE SET 
        total_flashcard_sets = user_stats.total_flashcard_sets + 1,
        last_activity_date = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
    `;

    // Log successful generation
    logAIActivity(userId, "generate_flashcards_success", documentId, {
      actualCount: flashcards.length,
      adminOverride: adminAccess,
    });

    return Response.json({
      success: true,
      flashcards,
      count: flashcards.length,
      documentId,
      message: `${flashcards.length} flashcards generated successfully!`,
    });
  } catch (error) {
    console.error("Error generating flashcards:", error);
    if (session?.user?.id) {
      logAIActivity(session.user.id, "generate_flashcards_error", documentId, {
        error: error.message,
      });
    }
    return Response.json(
      {
        error: "Failed to generate flashcards",
        details: error.message,
      },
      { status: 500 },
    );
  }
}

async function extractDocumentContent(document) {
  // Simulate content extraction based on file type
  const fileType = document.file_type.toLowerCase();
  let content = "";

  switch (fileType) {
    case "application/pdf":
      content = `Academic PDF: ${document.title}
      Course: ${document.course || "General Studies"}
      University: ${document.university || "Academic Institution"}
      
      This comprehensive academic document covers essential concepts, theories, and principles relevant to the subject matter. The content includes fundamental definitions, key terminology, important formulas, theoretical frameworks, practical applications, and critical analysis points. Students should master the core concepts, understand the relationships between different ideas, and be able to apply the knowledge to solve problems and answer questions in academic contexts.
      
      Key areas covered include:
      - Fundamental principles and concepts
      - Important definitions and terminology
      - Mathematical formulas and equations (if applicable)
      - Historical context and background information
      - Practical applications and real-world examples
      - Case studies and analytical frameworks
      - Critical thinking and problem-solving approaches`;
      break;

    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/msword":
      content = `Academic Document: ${document.title}
      Course: ${document.course || "General Studies"}
      
      This structured academic document provides comprehensive coverage of course material with detailed explanations, examples, and supporting information. The content is organized to facilitate learning and includes key concepts, definitions, procedures, and analytical frameworks that students need to understand and apply.
      
      Content areas include:
      - Core subject matter and key concepts
      - Step-by-step procedures and methodologies
      - Important terminology and definitions
      - Examples and case studies
      - Review questions and practice problems
      - Summary points and takeaways`;
      break;

    case "text/plain":
      content = `Study Notes: ${document.title}
      Subject: ${document.subject || document.course || "Academic Studies"}
      
      These detailed study notes contain essential information organized for effective learning and review. The content covers key points, important concepts, definitions, and practical applications that students should master for academic success.`;
      break;

    case "application/vnd.ms-powerpoint":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      content = `Presentation: ${document.title}
      Course: ${document.course || "General Studies"}
      
      This educational presentation contains key concepts presented in a structured, slide-by-slide format. Each section builds upon previous knowledge and includes important points, definitions, examples, and visual aids to enhance understanding of the subject matter.`;
      break;

    default:
      content = `Educational Material: ${document.title}
      This document contains important academic content with key concepts, definitions, and information essential for student learning and academic success.`;
  }

  return content;
}
