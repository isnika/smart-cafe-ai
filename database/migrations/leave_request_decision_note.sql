-- Apply once to existing smart_cafe_store_db installations before deploying the updated service.
ALTER TABLE Leave_Requests ADD COLUMN decision_note TEXT NULL AFTER reviewed_at;
