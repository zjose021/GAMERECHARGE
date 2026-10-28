/**
 * Phase 0 Test Runner for Firestore Security Rules (Dirty Dozen Verification)
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

describe('Firestore Fortress Rules Static & Structural Verification', () => {
  const rulesPath = path.join(process.cwd(), 'firestore.rules');
  const rulesContent = fs.readFileSync(rulesPath, 'utf8');

  it('Enforces rules_version = 2 and global default-deny catch-all', () => {
    assert.match(rulesContent, /rules_version\s*=\s*'2';/);
    assert.match(rulesContent, /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s+write:\s+if\s+false;\s*\}/);
  });

  it('Enforces email_verified == true in isSignedIn() to block Email Spoofing', () => {
    assert.match(rulesContent, /request\.auth\.token\.email_verified\s*==\s*true/);
  });

  it('Secures all 8 collections defined in firebase-blueprint.json including PII split collections', () => {
    const requiredMatches = [
      'match /admins/{adminId}',
      'match /cloud_backups/{backupId}',
      'match /catalog_games/{gameSlug}',
      'match /catalog_items/{itemId}',
      'match /cloud_orders/{orderId}',
      'match /cloud_users_public/{userDocId}',
      'match /cloud_users_private/{userDocId}',
      'match /cloud_gift_codes/{codeId}',
    ];
    for (const m of requiredMatches) {
      assert.ok(rulesContent.includes(m), `Missing rule block: ${m}`);
    }
  });

  it('Wraps every allow update block with its isValid[Entity](incoming()) validation helper first', () => {
    const updateBlocks = rulesContent.match(/allow\s+update:\s+if\s+([^\n;]+)/g) || [];
    assert.ok(updateBlocks.length >= 8);
    for (const block of updateBlocks) {
      assert.match(block, /allow\s+update:\s+if\s+isValid[A-Za-z]+\(incoming\(\)\)/);
    }
  });
});
