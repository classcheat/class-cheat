import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";

export async function POST(request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { documentId, title, subject, difficulty, questionCount } = await request.json();

    if (!documentId || !title) {
      return Response.json({ error: 'Document ID and title are required' }, { status: 400 });
    }

    // Fetch the document to ensure it exists and belongs to the user
    const documents = await sql`
      SELECT * FROM documents WHERE id = ${documentId} AND user_id = ${session.user.id}
    `;

    if (documents.length === 0) {
      return Response.json({ error: 'Document not found' }, { status: 404 });
    }

    const document = documents[0];
    const numQuestions = questionCount || 10;

    // Generate quiz using AI
    const aiResponse = await fetch('/integrations/chat-gpt/conversationgpt4', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            role: 'system',
            content: `You are an expert educational content creator. Generate quiz questions from document content. Create a mix of multiple-choice and short-answer questions that test understanding of key concepts. Make the questions appropriate for ${difficulty || 'Medium'} difficulty level. Each multiple-choice question should have 4 options (A, B, C, D) with only one correct answer.`
          },
          {
            role: 'user',
            content: `Generate ${numQuestions} quiz questions for the subject "${subject}" from a document titled "${document.title}". The document type is ${document.file_type}. Create questions that test comprehension, application, and analysis of the material. Include both multiple-choice (70%) and short-answer (30%) questions.`
          }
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
                    question_text: { type: "string" },
                    question_type: { 
                      type: "string",
                      enum: ["multiple_choice", "short_answer"]
                    },
                    correct_answer: { type: "string" },
                    option_a: { type: ["string", "null"] },
                    option_b: { type: ["string", "null"] },
                    option_c: { type: ["string", "null"] },
                    option_d: { type: ["string", "null"] }
                  },
                  required: ["question_text", "question_type", "correct_answer"],
                  additionalProperties: false
                }
              }
            },
            required: ["questions"],
            additionalProperties: false
          }
        }
      })
    });

    if (!aiResponse.ok) {
      throw new Error('AI generation failed');
    }

    const aiResult = await aiResponse.json();
    const generatedContent = JSON.parse(aiResult.choices[0].message.content);

    // Create quiz
    const quizResult = await sql`
      INSERT INTO quizzes (title, description, subject, difficulty, source_document_id, question_count, estimated_time_minutes, color, user_id)
      VALUES (
        ${title}, 
        ${`Generated from ${document.title}`}, 
        ${subject || 'Uncategorized'}, 
        ${difficulty || 'Medium'}, 
        ${documentId}, 
        ${generatedContent.questions.length}, 
        ${Math.ceil(generatedContent.questions.length * 1.5)}, 
        '#794CFF',
        ${session.user.id}
      )
      RETURNING *
    `;

    const quiz = quizResult[0];

    // Insert quiz questions
    const questionPromises = generatedContent.questions.map((question, index) => 
      sql`
        INSERT INTO quiz_questions (
          quiz_id, 
          question_text, 
          question_type, 
          correct_answer, 
          option_a, 
          option_b, 
          option_c, 
          option_d, 
          question_order
        )
        VALUES (
          ${quiz.id}, 
          ${question.question_text}, 
          ${question.question_type}, 
          ${question.correct_answer}, 
          ${question.option_a || null}, 
          ${question.option_b || null}, 
          ${question.option_c || null}, 
          ${question.option_d || null}, 
          ${index + 1}
        )
      `
    );

    await Promise.all(questionPromises);

    return Response.json({ 
      quiz,
      questionsGenerated: generatedContent.questions.length,
      message: 'Quiz generated successfully!'
    });

  } catch (error) {
    console.error('Error generating quiz:', error);
    return Response.json({ error: 'Failed to generate quiz' }, { status: 500 });
  }
}