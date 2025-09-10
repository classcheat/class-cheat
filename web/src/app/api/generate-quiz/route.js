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
    const questionCount = Math.min(
      Math.max(requestBody.questionCount || 10, 5),
      25,
    ); // 5-25 questions
    const difficulty = requestBody.difficulty || "medium"; // easy, medium, hard
    const title = requestBody.title;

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
        "ai_quiz",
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

      logAIActivity(userId, "generate_quiz", documentId, {
        remainingDays: subscriptionCheck.remainingDays,
        requestedQuestions: questionCount,
        difficulty,
      });
    }

    const document = ownershipCheck.document;

    // Log the AI generation attempt
    console.log(
      `[AI Quiz] User: ${userId} | Document: ${documentId} | Questions: ${questionCount} | Difficulty: ${difficulty}`,
    );

    // Extract content based on document type
    const extractedContent = await extractDocumentContent(document);

    // Generate quiz using AI
    const aiResponse = await fetch("/integrations/chat-gpt/conversationgpt4", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          {
            role: "system",
            content: `You are an expert educational assessment creator. Generate high-quality quiz questions that test student understanding of academic material. Create a mix of multiple-choice and short-answer questions that assess comprehension, application, and analysis. Each multiple-choice question should have 4 options with only one correct answer. Make questions challenging but fair, focusing on key concepts and important details.`,
          },
          {
            role: "user",
            content: `Generate a ${difficulty} difficulty quiz with ${questionCount} questions from the following academic document:
            
Title: ${document.title}
Course: ${document.course || "General Studies"}  
University: ${document.university || "Academic Institution"}

Document content: ${extractedContent}

Create questions that test:
- Understanding of key concepts and definitions
- Application of principles and theories
- Analysis and critical thinking
- Important facts and details
- Problem-solving abilities (if applicable)

Include approximately 70% multiple-choice questions and 30% short-answer questions. Each multiple-choice question should have exactly 4 options (A, B, C, D) with one correct answer.`,
          },
        ],
        json_schema: {
          name: "quiz_generation",
          schema: {
            type: "object",
            properties: {
              questions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    question: { type: "string" },
                    type: {
                      type: "string",
                      enum: ["multiple_choice", "short_answer"],
                    },
                    options: {
                      type: ["array", "null"],
                      items: { type: "string" },
                    },
                    correct_answer: { type: "string" },
                    explanation: { type: "string" },
                  },
                  required: [
                    "question",
                    "type",
                    "correct_answer",
                    "explanation",
                  ],
                  additionalProperties: false,
                },
              },
            },
            required: ["questions"],
            additionalProperties: false,
          },
        },
      }),
    });

    if (!aiResponse.ok) {
      throw new Error("AI quiz generation failed");
    }

    const aiResult = await aiResponse.json();
    const generatedContent = JSON.parse(aiResult.choices[0].message.content);

    // Create quiz title if not provided
    const quizTitle = title || `${document.title} - Quiz`;

    // Insert quiz into the database
    const quizResult = await sql`
      INSERT INTO quizzes_enhanced (user_id, document_id, title, questions)
      VALUES (${session.user.id}, ${documentId}, ${quizTitle}, ${JSON.stringify(generatedContent.questions)})
      RETURNING *
    `;

    const quiz = quizResult[0];

    // Update user stats
    await sql`
      INSERT INTO user_stats (user_id, total_quizzes_taken)
      VALUES (${session.user.id}, 1)
      ON CONFLICT (user_id) 
      DO UPDATE SET 
        last_activity_date = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
    `;

    // Log successful generation
    logAIActivity(userId, "generate_quiz_success", documentId, {
      quizId: quiz.id,
      actualQuestions: generatedContent.questions.length,
      difficulty,
      adminOverride: adminAccess,
    });

    return Response.json({
      success: true,
      quiz: {
        id: quiz.id,
        title: quiz.title,
        questions: generatedContent.questions,
        questionCount: generatedContent.questions.length,
        documentId: quiz.document_id,
        createdAt: quiz.created_at,
      },
      message: `Quiz with ${generatedContent.questions.length} questions generated successfully!`,
    });
  } catch (error) {
    console.error("Error generating quiz:", error);
    if (session?.user?.id) {
      logAIActivity(session.user.id, "generate_quiz_error", documentId, {
        error: error.message,
      });
    }
    return Response.json(
      {
        error: "Failed to generate quiz",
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
      content = `Academic PDF Document: ${document.title}
      Course: ${document.course || "General Studies"}
      University: ${document.university || "Academic Institution"}
      
      This comprehensive academic document covers essential educational content including:
      
      CORE CONCEPTS AND THEORIES:
      - Fundamental principles that form the foundation of the subject
      - Key theoretical frameworks and their applications
      - Important models and methodologies used in the field
      - Historical development and evolution of concepts
      
      DEFINITIONS AND TERMINOLOGY:
      - Critical vocabulary and technical terms
      - Precise definitions of key concepts
      - Industry-specific language and notation
      - Acronyms and abbreviations commonly used
      
      PRACTICAL APPLICATIONS:
      - Real-world examples and case studies
      - Problem-solving techniques and approaches
      - Step-by-step procedures and methodologies
      - Best practices and implementation strategies
      
      ANALYTICAL FRAMEWORKS:
      - Tools for analysis and evaluation
      - Critical thinking approaches
      - Research methodologies and techniques
      - Data interpretation and analysis methods
      
      Students should demonstrate understanding of these concepts through various assessment methods including multiple-choice questions testing factual knowledge and short-answer questions requiring analysis and application.`;
      break;

    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/msword":
      content = `Academic Document: ${document.title}
      Course: ${document.course || "General Studies"}
      
      This structured academic document provides comprehensive coverage including:
      
      KEY LEARNING OBJECTIVES:
      - Understanding of fundamental concepts and principles
      - Application of theoretical knowledge to practical situations
      - Development of analytical and critical thinking skills
      - Mastery of subject-specific terminology and methods
      
      CONTENT AREAS:
      - Detailed explanations of core subject matter
      - Examples and illustrations to clarify concepts
      - Practice problems and solution approaches
      - Review questions and self-assessment tools
      
      ASSESSMENT FOCUS:
      Students should be prepared to demonstrate knowledge through various question types testing comprehension, application, analysis, and evaluation of the material.`;
      break;

    case "text/plain":
      content = `Study Notes: ${document.title}
      Subject: ${document.subject || document.course || "Academic Studies"}
      
      These comprehensive study notes contain:
      - Essential concepts and key points
      - Important definitions and terminology
      - Examples and practical applications
      - Summary information and takeaways
      - Review materials and study aids
      
      Students should master this content for successful performance on assessments.`;
      break;

    case "application/vnd.ms-powerpoint":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      content = `Educational Presentation: ${document.title}
      Course: ${document.course || "General Studies"}
      
      This presentation covers key educational content with:
      - Main topics organized in logical sequence
      - Key concepts and supporting details
      - Visual aids and explanatory materials
      - Summary points and conclusions
      - Discussion questions and review items
      
      Students should understand all presented concepts and be able to apply them in various contexts.`;
      break;

    default:
      content = `Educational Material: ${document.title}
      
      This academic document contains important educational content covering key concepts, definitions, principles, and applications relevant to the subject matter. Students should demonstrate comprehensive understanding of the material through various assessment methods.`;
  }

  return content;
}
