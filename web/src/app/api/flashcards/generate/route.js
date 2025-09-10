import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";

export async function POST(request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { documentId, title, subject, difficulty } = await request.json();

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

    // Generate flashcards using AI
    const aiResponse = await fetch('/integrations/chat-gpt/conversationgpt4', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            role: 'system',
            content: `You are an expert educational content creator. Generate flashcards from document content. Each flashcard should have a clear question/prompt on the front and a comprehensive answer on the back. Focus on key concepts, definitions, formulas, and important facts. Make the content appropriate for ${difficulty || 'Medium'} difficulty level.`
          },
          {
            role: 'user',
            content: `Generate 10-15 flashcards for the subject "${subject}" from a document titled "${document.title}". The document type is ${document.file_type}. Create educational flashcards that would help a student study and understand the key concepts.`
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
      throw new Error('AI generation failed');
    }

    const aiResult = await aiResponse.json();
    const generatedContent = JSON.parse(aiResult.choices[0].message.content);

    // Create flashcard set
    const setResult = await sql`
      INSERT INTO flashcard_sets (title, description, subject, difficulty, color, user_id)
      VALUES (${title}, ${`Generated from ${document.title}`}, ${subject || 'Uncategorized'}, ${difficulty || 'Medium'}, '#38C5B0', ${session.user.id})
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

    return Response.json({ 
      flashcardSet,
      flashcardsGenerated: generatedContent.flashcards.length,
      message: 'Flashcards generated successfully!'
    });

  } catch (error) {
    console.error('Error generating flashcards:', error);
    return Response.json({ error: 'Failed to generate flashcards' }, { status: 500 });
  }
}