-- CreateIndex
CREATE INDEX "User_role_deletedAt_idx" ON "User"("role", "deletedAt");

-- CreateIndex
CREATE INDEX "User_locationId_idx" ON "User"("locationId");

-- CreateIndex
CREATE INDEX "User_walletAddress_idx" ON "User"("walletAddress");

-- CreateIndex
CREATE INDEX "User_verified_idx" ON "User"("verified");

-- CreateIndex
CREATE INDEX "User_onboardingCompleted_idx" ON "User"("onboardingCompleted");

-- CreateIndex
CREATE INDEX "User_createdAt_deletedAt_idx" ON "User"("createdAt", "deletedAt");

-- CreateIndex
CREATE INDEX "Worker_isActive_deletedAt_idx" ON "Worker"("isActive", "deletedAt");

-- CreateIndex
CREATE INDEX "Worker_isActive_deletedAt_createdAt_idx" ON "Worker"("isActive", "deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "Worker_isActive_categoryId_deletedAt_createdAt_idx" ON "Worker"("isActive", "categoryId", "deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "Worker_locationId_isActive_idx" ON "Worker"("locationId", "isActive");

-- CreateIndex
CREATE INDEX "Worker_curatorId_isActive_idx" ON "Worker"("curatorId", "isActive");

-- CreateIndex
CREATE INDEX "Worker_isVerified_isActive_idx" ON "Worker"("isVerified", "isActive");

-- CreateIndex
CREATE INDEX "Worker_walletAddress_idx" ON "Worker"("walletAddress");

-- CreateIndex
CREATE INDEX "Worker_stellarContractId_idx" ON "Worker"("stellarContractId");

-- CreateIndex
CREATE INDEX "Worker_updatedAt_idx" ON "Worker"("updatedAt");

-- CreateIndex
CREATE INDEX "Bookmark_workerId_idx" ON "Bookmark"("workerId");

-- CreateIndex
CREATE INDEX "Bookmark_userId_createdAt_idx" ON "Bookmark"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PortfolioItem_workerId_order_idx" ON "PortfolioItem"("workerId", "order");

-- CreateIndex
CREATE INDEX "Review_workerId_status_createdAt_idx" ON "Review"("workerId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Review_workerId_createdAt_idx" ON "Review"("workerId", "createdAt");

-- CreateIndex
CREATE INDEX "Review_status_createdAt_idx" ON "Review"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Review_flagged_idx" ON "Review"("flagged");

-- CreateIndex
CREATE INDEX "Review_userId_idx" ON "Review"("userId");

-- CreateIndex
CREATE INDEX "Subscription_tier_idx" ON "Subscription"("tier");

-- CreateIndex
CREATE INDEX "Subscription_stripeCustomerId_idx" ON "Subscription"("stripeCustomerId");

-- CreateIndex
CREATE INDEX "Subscription_stripeSubId_idx" ON "Subscription"("stripeSubId");

-- CreateIndex
CREATE INDEX "Subscription_currentPeriodEnd_idx" ON "Subscription"("currentPeriodEnd");

-- CreateIndex
CREATE INDEX "Dispute_status_createdAt_idx" ON "Dispute"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Dispute_workerId_status_idx" ON "Dispute"("workerId", "status");

-- CreateIndex
CREATE INDEX "Dispute_resolvedById_idx" ON "Dispute"("resolvedById");

-- CreateIndex
CREATE INDEX "UserInteraction_workerId_type_createdAt_idx" ON "UserInteraction"("workerId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "UserInteraction_userId_type_createdAt_idx" ON "UserInteraction"("userId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "WebhookSubscription_isActive_idx" ON "WebhookSubscription"("isActive");

-- CreateIndex
CREATE INDEX "WebhookLog_subscriptionId_createdAt_idx" ON "WebhookLog"("subscriptionId", "createdAt");

-- CreateIndex
CREATE INDEX "WebhookLog_success_idx" ON "WebhookLog"("success");

-- CreateIndex
CREATE INDEX "WebhookLog_createdAt_idx" ON "WebhookLog"("createdAt");

-- CreateIndex
CREATE INDEX "VerificationRequest_status_createdAt_idx" ON "VerificationRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationRequest_requestedById_idx" ON "VerificationRequest"("requestedById");

-- CreateIndex
CREATE INDEX "VerificationRequest_reviewedById_idx" ON "VerificationRequest"("reviewedById");

-- CreateIndex
CREATE INDEX "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_resource_resourceId_idx" ON "AuditLog"("resource", "resourceId");

-- CreateIndex
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "ContactRequest_fromUserId_idx" ON "ContactRequest"("fromUserId");

-- CreateIndex
CREATE INDEX "ContactRequest_workerId_createdAt_idx" ON "ContactRequest"("workerId", "createdAt");

-- CreateIndex
CREATE INDEX "ContactRequest_status_createdAt_idx" ON "ContactRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "InsuranceDocument_status_idx" ON "InsuranceDocument"("status");

-- CreateIndex
CREATE INDEX "InsuranceDocument_status_expiresAt_idx" ON "InsuranceDocument"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Referral_status_idx" ON "Referral"("status");

-- CreateIndex
CREATE INDEX "Referral_referrerId_status_idx" ON "Referral"("referrerId", "status");

-- CreateIndex
CREATE INDEX "Referral_createdAt_idx" ON "Referral"("createdAt");

-- CreateIndex
CREATE INDEX "Job_status_createdAt_idx" ON "Job"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Job_status_expiresAt_idx" ON "Job"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Job_categoryId_status_idx" ON "Job"("categoryId", "status");

-- CreateIndex
CREATE INDEX "Job_locationId_idx" ON "Job"("locationId");

-- CreateIndex
CREATE INDEX "Job_postedById_status_idx" ON "Job"("postedById", "status");

-- CreateIndex
CREATE INDEX "Job_postedById_createdAt_idx" ON "Job"("postedById", "createdAt");

-- CreateIndex
CREATE INDEX "Job_urgency_idx" ON "Job"("urgency");

-- CreateIndex
CREATE INDEX "Job_createdAt_idx" ON "Job"("createdAt");

-- CreateIndex
CREATE INDEX "JobApplication_jobId_status_idx" ON "JobApplication"("jobId", "status");

-- CreateIndex
CREATE INDEX "JobApplication_workerId_status_idx" ON "JobApplication"("workerId", "status");

-- CreateIndex
CREATE INDEX "JobApplication_status_createdAt_idx" ON "JobApplication"("status", "createdAt");

-- CreateIndex
CREATE INDEX "JobMessage_jobId_createdAt_idx" ON "JobMessage"("jobId", "createdAt");

-- CreateIndex
CREATE INDEX "JobMessage_recipientId_readAt_idx" ON "JobMessage"("recipientId", "readAt");

-- CreateIndex
CREATE INDEX "JobMessage_recipientId_createdAt_idx" ON "JobMessage"("recipientId", "createdAt");

-- CreateIndex
CREATE INDEX "ProfileView_workerId_viewedAt_idx" ON "ProfileView"("workerId", "viewedAt");

-- CreateIndex
CREATE INDEX "ProfileView_viewedAt_idx" ON "ProfileView"("viewedAt");

-- CreateIndex
CREATE INDEX "WorkerTipEvent_txHash_idx" ON "WorkerTipEvent"("txHash");

-- CreateIndex
CREATE INDEX "SearchAnalytics_hasFilters_createdAt_idx" ON "SearchAnalytics"("hasFilters", "createdAt");

-- CreateIndex
CREATE INDEX "RefreshToken_userId_revokedAt_idx" ON "RefreshToken"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "RefreshToken_expiresAt_idx" ON "RefreshToken"("expiresAt");

-- CreateIndex
CREATE INDEX "IdempotencyKey_userId_idx" ON "IdempotencyKey"("userId");

-- CreateIndex
CREATE INDEX "StellarAccount_lastSyncedAt_idx" ON "StellarAccount"("lastSyncedAt");

-- CreateIndex
CREATE INDEX "MediaAsset_createdAt_idx" ON "MediaAsset"("createdAt");

-- CreateIndex
CREATE INDEX "EscrowRecord_jobId_idx" ON "EscrowRecord"("jobId");

-- CreateIndex
CREATE INDEX "EscrowRecord_txId_idx" ON "EscrowRecord"("txId");

-- CreateIndex
CREATE INDEX "EscrowRecord_status_expiresAt_idx" ON "EscrowRecord"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "EscrowRecord_createdAt_idx" ON "EscrowRecord"("createdAt");

-- CreateIndex
CREATE INDEX "EscrowDispute_filedById_idx" ON "EscrowDispute"("filedById");

-- CreateIndex
CREATE INDEX "EscrowDispute_status_createdAt_idx" ON "EscrowDispute"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_read_createdAt_idx" ON "Notification"("userId", "read", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_type_idx" ON "Notification"("userId", "type");

-- CreateIndex
CREATE INDEX "Notification_createdAt_idx" ON "Notification"("createdAt");

-- CreateIndex
CREATE INDEX "ReviewHelpful_userId_idx" ON "ReviewHelpful"("userId");

-- CreateIndex
CREATE INDEX "Conversation_initiatorId_idx" ON "Conversation"("initiatorId");

-- CreateIndex
CREATE INDEX "Conversation_updatedAt_idx" ON "Conversation"("updatedAt");

-- CreateIndex
CREATE INDEX "Conversation_createdAt_idx" ON "Conversation"("createdAt");

-- CreateIndex
CREATE INDEX "ConversationParticipant_conversationId_idx" ON "ConversationParticipant"("conversationId");

-- CreateIndex
CREATE INDEX "ConversationParticipant_userId_lastReadAt_idx" ON "ConversationParticipant"("userId", "lastReadAt");

-- CreateIndex
CREATE INDEX "Message_senderId_idx" ON "Message"("senderId");

-- CreateIndex
CREATE INDEX "Message_conversationId_readAt_idx" ON "Message"("conversationId", "readAt");

