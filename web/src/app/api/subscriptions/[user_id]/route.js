import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";
import {
  checkSubscriptionAccess,
  isAdmin,
} from "@/app/api/utils/subscriptionMiddleware";

export async function GET(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { user_id } = params;
    const requestingUserId = session.user.id;
    const userEmail = session.user.email;
    const adminAccess = isAdmin(userEmail);

    // Security check: Users can only access their own subscription unless they're admin
    if (user_id !== requestingUserId && !adminAccess) {
      return Response.json(
        {
          error: "Access denied",
          message: "You can only access your own subscription details",
        },
        { status: 403 },
      );
    }

    // Get comprehensive subscription details using middleware
    const subscriptionCheck = await checkSubscriptionAccess(
      user_id,
      "subscription_details",
    );

    // Log the subscription access
    console.log(
      `[Subscription Access] Requesting User: ${requestingUserId} | Target User: ${user_id} | Admin: ${adminAccess}`,
    );

    // Fetch or create subscription record
    let subscriptions = await sql`
      SELECT * FROM subscriptions WHERE user_id = ${user_id}
    `;

    let subscription;

    if (subscriptions.length === 0) {
      // Create 7-day trial for new user
      const trialEnd = new Date();
      trialEnd.setDate(trialEnd.getDate() + 7);

      const newSubscriptionResult = await sql`
        INSERT INTO subscriptions (user_id, plan, status, trial_end, active_until)
        VALUES (${user_id}, 'trial', 'active', ${trialEnd.toISOString()}, ${trialEnd.toISOString()})
        RETURNING *
      `;
      subscription = newSubscriptionResult[0];
      console.log(`[New Trial] Created 7-day trial for user: ${user_id}`);
    } else {
      subscription = subscriptions[0];
    }

    // Calculate subscription status and limits
    const now = new Date();
    const trialEnd = subscription.trial_end
      ? new Date(subscription.trial_end)
      : null;
    const activeUntil = subscription.active_until
      ? new Date(subscription.active_until)
      : null;

    // Determine current status
    let isTrialActive = false;
    let isPremiumActive = false;

    if (trialEnd && now < trialEnd && subscription.plan === "trial") {
      isTrialActive = true;
    } else if (
      activeUntil &&
      now < activeUntil &&
      subscription.plan === "premium"
    ) {
      isPremiumActive = true;
    }

    const isSubscriptionActive = isTrialActive || isPremiumActive;

    // Define enhanced plan limits and features
    const planFeatures = {
      trial: {
        documentsPerMonth: 50,
        flashcardsPerDocument: 50,
        quizzesPerDocument: 10,
        summariesPerMonth: 50,
        aiRequestsPerMonth: 100,
        storage: "1GB",
        features: [
          "Upload up to 50 documents",
          "AI-powered summaries",
          "Generate flashcards & quizzes",
          "Basic analytics",
          "1GB storage space",
        ],
      },
      premium: {
        documentsPerMonth: -1, // unlimited
        flashcardsPerDocument: -1,
        quizzesPerDocument: -1,
        summariesPerMonth: -1,
        aiRequestsPerMonth: -1,
        storage: "10GB",
        features: [
          "Unlimited document uploads",
          "Unlimited AI generations",
          "Advanced study analytics",
          "Priority support",
          "10GB storage space",
          "Export capabilities",
        ],
      },
      free: {
        documentsPerMonth: 0,
        flashcardsPerDocument: 0,
        quizzesPerDocument: 0,
        summariesPerMonth: 0,
        aiRequestsPerMonth: 0,
        storage: "0MB",
        features: ["Trial expired - Upgrade to continue"],
      },
    };

    // Get current month's usage
    const currentMonth = new Date();
    const firstDayOfMonth = new Date(
      currentMonth.getFullYear(),
      currentMonth.getMonth(),
      1,
    );

    const [
      documentsThisMonth,
      summariesThisMonth,
      flashcardsThisMonth,
      quizzesThisMonth,
    ] = await sql.transaction([
      sql`
        SELECT COUNT(*) as count FROM documents 
        WHERE user_id = ${user_id} AND created_at >= ${firstDayOfMonth.toISOString()}
      `,
      sql`
        SELECT COUNT(*) as count FROM documents 
        WHERE user_id = ${user_id} AND summary IS NOT NULL AND updated_at >= ${firstDayOfMonth.toISOString()}
      `,
      sql`
        SELECT COUNT(*) as count FROM flashcards_qa 
        WHERE user_id = ${user_id} AND created_at >= ${firstDayOfMonth.toISOString()}
      `,
      sql`
        SELECT COUNT(*) as count FROM quizzes_enhanced 
        WHERE user_id = ${user_id} AND created_at >= ${firstDayOfMonth.toISOString()}
      `,
    ]);

    const usage = {
      documentsThisMonth: parseInt(documentsThisMonth[0].count),
      summariesThisMonth: parseInt(summariesThisMonth[0].count),
      flashcardsThisMonth: parseInt(flashcardsThisMonth[0].count),
      quizzesThisMonth: parseInt(quizzesThisMonth[0].count),
    };

    // Calculate days remaining
    let daysRemaining = 0;
    if (isTrialActive && trialEnd) {
      daysRemaining = Math.ceil((trialEnd - now) / (1000 * 60 * 60 * 24));
    } else if (isPremiumActive && activeUntil) {
      daysRemaining = Math.ceil((activeUntil - now) / (1000 * 60 * 60 * 24));
    }

    // Determine current plan for features
    let currentPlan = "free";
    if (isTrialActive) currentPlan = "trial";
    if (isPremiumActive) currentPlan = "premium";

    // Prepare upgrade information
    const upgradeInfo =
      currentPlan !== "premium"
        ? {
            benefits: [
              "Unlimited document uploads",
              "Unlimited AI-powered summaries",
              "Unlimited flashcard generation",
              "Unlimited quiz creation",
              "Priority customer support",
              "Advanced study analytics",
              "10GB storage space",
              "Export features",
            ],
            pricing: {
              monthly: { price: "$9.99", billingCycle: "month" },
              yearly: {
                price: "$99.99",
                savings: "$19.89",
                billingCycle: "year",
              },
            },
          }
        : null;

    return Response.json({
      success: true,
      subscription: {
        id: subscription.id,
        userId: subscription.user_id,
        plan: subscription.plan,
        status: subscription.status,
        isActive: isSubscriptionActive,
        isTrialActive: isTrialActive,
        isPremiumActive: isPremiumActive,
        trialEnd: subscription.trial_end,
        activeUntil: subscription.active_until,
        daysRemaining: daysRemaining,
        createdAt: subscription.created_at,
      },
      limits: planFeatures[currentPlan],
      usage: usage,
      features: planFeatures[currentPlan].features,
      canUpgrade: currentPlan !== "premium",
      needsUpgrade: !isSubscriptionActive,
      upgradeInfo,
      accessInfo: {
        requestedBy: requestingUserId,
        targetUser: user_id,
        isOwnSubscription: user_id === requestingUserId,
        adminAccess: adminAccess,
      },
    });
  } catch (error) {
    console.error("Error fetching subscription:", error);
    return Response.json(
      {
        error: "Failed to fetch subscription data",
        details: error.message,
      },
      { status: 500 },
    );
  }
}
