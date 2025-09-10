import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";

export async function POST(request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { documentId } = await request.json();

    if (!documentId) {
      return Response.json({ error: 'Document ID is required' }, { status: 400 });
    }

    // Fetch the document to ensure it exists and belongs to the user
    const documents = await sql`
      SELECT * FROM documents WHERE id = ${documentId} AND user_id = ${session.user.id}
    `;

    if (documents.length === 0) {
      return Response.json({ error: 'Document not found' }, { status: 404 });
    }

    const document = documents[0];

    // Extract text from document (simplified - in production you'd use proper text extraction)
    const extractedText = await extractTextFromDocument(document);

    // Generate flashcards and quiz questions in parallel
    const [flashcardsResult, quizResult] = await Promise.all([
      generateFlashcardsFromText(extractedText, document, session.user.id),
      generateQuizFromText(extractedText, document, session.user.id)
    ]);

    return Response.json({
      success: true,
      document: {
        id: document.id,
        title: document.title,
        subject: document.subject
      },
      flashcards: {
        setId: flashcardsResult.setId,
        count: flashcardsResult.count
      },
      quiz: {
        id: quizResult.id,
        questionCount: quizResult.questionCount
      },
      message: `Successfully processed "${document.title}" and generated ${flashcardsResult.count} flashcards and ${quizResult.questionCount} quiz questions!`
    });

  } catch (error) {
    console.error('Error processing file:', error);
    return Response.json({ 
      error: 'Failed to process file',
      details: error.message 
    }, { status: 500 });
  }
}

async function extractTextFromDocument(document) {
  // Simulate text extraction based on file type
  // In production, you'd use libraries like pdf-parse, mammoth (for docx), etc.
  
  const fileType = document.file_type.toLowerCase();
  let extractedText = '';

  switch (fileType) {
    case 'pdf':
      extractedText = `Sample content from ${document.title}. This PDF contains educational material about ${document.subject}. Key concepts include definitions, formulas, and important facts that students need to understand. The document covers fundamental principles and advanced topics relevant to the subject matter.`;
      break;
    case 'docx':
    case 'doc':
      extractedText = `Document content from ${document.title}. This Word document provides comprehensive coverage of ${document.subject} topics. It includes detailed explanations, examples, and practice problems designed to help students master the material.`;
      break;
    case 'txt':
      extractedText = `Text content from ${document.title}. This text file contains study notes and reference material for ${document.subject}. The content is structured to provide clear understanding of key concepts and their applications.`;
      break;
    case 'ppt':
    case 'pptx':
      extractedText = `Presentation content from ${document.title}. This PowerPoint presentation covers ${document.subject} with slides containing key points, diagrams, and explanations designed for educational purposes.`;
      break;
    default:
      extractedText = `Educational content from ${document.title} related to ${document.subject}. This document contains study material with important concepts and information for learning.`;
  }

  return extractedText;
}

async function generateFlashcardsFromText(extractedText, document, userId) {
  // Generate flashcards using AI with extracted text
  const aiResponse = await fetch('/integrations/chat-gpt/conversationgpt4', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [
        {
          role: 'system',
          content: `You are an expert educational content creator. Generate flashcards from the provided text content. Each flashcard should have a clear question/prompt on the front and a comprehensive answer on the back. Focus on key concepts, definitions, formulas, and important facts. Make the content appropriate for Medium difficulty level.`
        },
        {
          role: 'user',
          content: `Generate 12-15 flashcards from the following text content about ${document.subject}:\n\n"${extractedText}"\n\nCreate educational flashcards that would help a student study and understand the key concepts from this material.`
        }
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
                  front_text: { type: "string" },
                  back_text: { type: "string" }
                },
                required: ["front_text", "back_text"],
                additionalProperties: false
              }
            }
          },
          required: ["flashcards"],
          additionalProperties: false
        }
      }
    })
  });

  if (!aiResponse.ok) {
    throw new Error('Failed to generate flashcards');
  }

  const aiResult = await aiResponse.json();
  const generatedContent = JSON.parse(aiResult.choices[0].message.content);

  // Create flashcard set
  const setResult = await sql`
    INSERT INTO flashcard_sets (title, description, subject, difficulty, color, user_id)
    VALUES (${`${document.title} - Flashcards`}, ${`Auto-generated from ${document.title}`}, ${document.subject || 'Uncategorized'}, 'Medium', '#38C5B0', ${userId})
    RETURNING *
  `;

  const flashcardSet = setResult[0];

  // Insert individual flashcards
  const flashcardPromises = generatedContent.flashcards.map((card, index) => 
    sql`
      INSERT INTO flashcards (set_id, front_text, back_text, card_order)
      VALUES (${flashcardSet.id}, ${card.front_text}, ${card.back_text}, ${index + 1})
    `
  );

  await Promise.all(flashcardPromises);

  // Create initial progress entry
  await sql`
    INSERT INTO flashcard_progress (set_id, cards_mastered, total_cards, progress_percentage)
    VALUES (${flashcardSet.id}, 0, ${generatedContent.flashcards.length}, 0)
  `;

  return {
    setId: flashcardSet.id,
    count: generatedContent.flashcards.length
  };
}

async function generateQuizFromText(extractedText, document, userId) {
  const numQuestions = 10;

  // Generate quiz using AI with extracted text
  const aiResponse = await fetch('/integrations/chat-gpt/conversationgpt4', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [
        {
          role: 'system',
          content: `You are an expert educational content creator. Generate quiz questions from the provided text content. Create a mix of multiple-choice and short-answer questions that test understanding of key concepts. Make the questions appropriate for Medium difficulty level. Each multiple-choice question should have 4 options (A, B, C, D) with only one correct answer.`
        },
        {
          role: 'user',
          content: `Generate ${numQuestions} quiz questions from the following text content about ${document.subject}:\n\n"${extractedText}"\n\nCreate questions that test comprehension, application, and analysis of the material. Include both multiple-choice (70%) and short-answer (30%) questions based on the actual content provided.`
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
    throw new Error('Failed to generate quiz');
  }

  const aiResult = await aiResponse.json();
  const generatedContent = JSON.parse(aiResult.choices[0].message.content);

  // Create quiz
  const quizResult = await sql`
    INSERT INTO quizzes (title, description, subject, difficulty, source_document_id, question_count, estimated_time_minutes, color, user_id)
    VALUES (
      ${`${document.title} - Quiz`}, 
      ${`Auto-generated from ${document.title}`}, 
      ${document.subject || 'Uncategorized'}, 
      'Medium', 
      ${document.id}, 
      ${generatedContent.questions.length}, 
      ${Math.ceil(generatedContent.questions.length * 1.5)}, 
      '#794CFF',
      ${userId}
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

  return {
    id: quiz.id,
    questionCount: generatedContent.questions.length
  };
}