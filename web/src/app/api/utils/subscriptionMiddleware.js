import sql from "@/app/api/utils/sql";

export async function checkSubscriptionAccess(userId, featureType = 'ai_generation') {
  try {
    // Get user subscription
    const subscriptions = await sql`
      SELECT * FROM subscriptions WHERE user_id = ${userId}
    `;

    let subscription = subscriptions[0];

    // Create free trial if no subscription exists
    if (!subscription) {
      const trialEnd = new Date();
      trialEnd.setDate(trialEnd.getDate() + 7); // 7 days free trial

      await sql`
        INSERT INTO subscriptions (user_id, plan, trial_end, status, active_until)
        VALUES (${userId}, 'trial', ${trialEnd.toISOString()}, 'active', ${trialEnd.toISOString()})
      `;

      subscription = {
        user_id: userId,
        plan: 'trial',
        trial_end: trialEnd,
        status: 'active',
        active_until: trialEnd
      };

      console.log(`Created 7-day free trial for user: ${userId}`);
    }

    const now = new Date();
    const isTrialActive = subscription.trial_end && new Date(subscription.trial_end) > now;
    const isPremiumActive = subscription.plan === 'premium' && 
                           subscription.active_until && 
                           new Date(subscription.active_until) > now;

    // Check access
    if (subscription.status === 'active' && (isTrialActive || isPremiumActive)) {
      return { 
        hasAccess: true, 
        subscription,
        remainingDays: isTrialActive ? 
          Math.ceil((new Date(subscription.trial_end) - now) / (1000 * 60 * 60 * 24)) :
          Math.ceil((new Date(subscription.active_until) - now) / (1000 * 60 * 60 * 24))
      };
    }

    // Update expired subscription status
    if (subscription.status === 'active' && !isTrialActive && !isPremiumActive) {
      await sql`
        UPDATE subscriptions 
        SET status = 'expired' 
        WHERE user_id = ${userId}
      `;
    }

    return { 
      hasAccess: false, 
      subscription: { ...subscription, status: 'expired' },
      message: 'Upgrade to Premium to use this feature. Your free trial has expired.'
    };

  } catch (error) {
    console.error('Subscription check error:', error);
    return { 
      hasAccess: false, 
      error: 'Unable to verify subscription status',
      message: 'Please try again later or contact support.'
    };
  }
}

export async function checkDocumentOwnership(documentId, userId, isAdmin = false) {
  try {
    if (isAdmin) {
      // Admin can access any document
      const documents = await sql`
        SELECT * FROM documents WHERE id = ${documentId}
      `;
      return documents.length > 0 ? { hasAccess: true, document: documents[0] } : { hasAccess: false };
    }

    // Regular user can only access their own documents
    const documents = await sql`
      SELECT * FROM documents WHERE id = ${documentId} AND user_id = ${userId}
    `;

    if (documents.length === 0) {
      return { 
        hasAccess: false, 
        message: 'Document not found or you do not have permission to access it.'
      };
    }

    return { hasAccess: true, document: documents[0] };
  } catch (error) {
    console.error('Document ownership check error:', error);
    return { hasAccess: false, error: 'Unable to verify document access' };
  }
}

export function logAIActivity(userId, action, documentId, details = {}) {
  console.log(`[AI Activity] User: ${userId} | Action: ${action} | Document: ${documentId} | Details:`, details);
  // In production, you'd save this to a dedicated logging table
}

export function isAdmin(userEmail) {
  // Add admin email addresses here
  const adminEmails = ['admin@classcheat.com', 'support@classcheat.com'];
  return adminEmails.includes(userEmail?.toLowerCase());
}