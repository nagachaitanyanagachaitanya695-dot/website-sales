'use strict';
// Outgoing messages. RULE: nothing leaves the app until the owner approves it.
// Messages are queued as 'pending_approval'; only approve() — callable by the owner — can send.

function waLink(phone10, text) {
  return `https://wa.me/91${phone10}?text=${encodeURIComponent(text)}`;
}

// Default: no provider. Approving marks the message ready and gives a wa.me link
// so the owner can send it from their own phone.
const manualAdapter = {
  name: 'manual',
  async send(msg) {
    return { status: 'approved', manualLink: msg.channel === 'whatsapp' ? waLink(msg.recipient, msg.body) : null };
  },
};

// WhatsApp Cloud API (Meta). Enabled only when both secrets are present in the environment.
// Needs network access to graph.facebook.com. Free-text messages only deliver inside a
// 24-hour customer-service window; outside it Meta requires an approved template.
function whatsappCloudAdapter({ token, phoneNumberId, fetchImpl = fetch }) {
  return {
    name: 'whatsapp_cloud',
    async send(msg) {
      if (msg.channel !== 'whatsapp') throw new Error(`whatsapp_cloud cannot send ${msg.channel}`);
      const res = await fetchImpl(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: `91${msg.recipient}`, type: 'text', text: { body: msg.body } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `WhatsApp API HTTP ${res.status}`);
      return { status: 'sent', providerRef: data?.messages?.[0]?.id || null };
    },
  };
}

function pickAdapter(env = process.env) {
  if (env.MESSAGING_PROVIDER === 'whatsapp_cloud') {
    if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
      console.warn('[messaging] whatsapp_cloud selected but WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID missing — using manual mode');
      return manualAdapter;
    }
    return whatsappCloudAdapter({ token: env.WHATSAPP_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID });
  }
  return manualAdapter;
}

function makeOutbox(db, adapter) {
  return {
    queue({ bookingId, purpose, channel, recipient, body, createdBy }) {
      // Someone who asked not to be contacted never gets a message queued.
      if (purpose !== 'owner_summary' && recipient && db.prepare('SELECT 1 FROM contact_optouts WHERE phone = ?').get(recipient)) return null;
      const r = db.prepare(`INSERT INTO outbox (booking_id, purpose, channel, recipient, body, created_by)
        VALUES (?, ?, ?, ?, ?, ?)`).run(bookingId ?? null, purpose, channel, recipient, body, createdBy ?? null);
      return Number(r.lastInsertRowid);
    },
    list(status) {
      const sql = `SELECT o.*, b.name AS business_name FROM outbox o
        LEFT JOIN bookings k ON k.id = o.booking_id LEFT JOIN businesses b ON b.id = k.business_id
        ${status ? 'WHERE o.status = ?' : ''} ORDER BY o.id DESC LIMIT 200`;
      return status ? db.prepare(sql).all(status) : db.prepare(sql).all();
    },
    edit(id, body) {
      const r = db.prepare(`UPDATE outbox SET body = ? WHERE id = ? AND status = 'pending_approval'`).run(body, id);
      return r.changes === 1;
    },
    reject(id, user) {
      if (user.role !== 'owner') throw Object.assign(new Error('Only the owner can decide on messages'), { status: 403 });
      const r = db.prepare(`UPDATE outbox SET status='rejected', decided_by=?, decided_at=datetime('now')
        WHERE id=? AND status='pending_approval'`).run(user.id, id);
      return r.changes === 1;
    },
    async approve(id, user) {
      if (user.role !== 'owner') throw Object.assign(new Error('Only the owner can approve messages'), { status: 403 });
      const msg = db.prepare('SELECT * FROM outbox WHERE id = ?').get(id);
      if (!msg) throw Object.assign(new Error('Message not found'), { status: 404 });
      if (msg.status !== 'pending_approval') throw Object.assign(new Error(`Message is already ${msg.status}`), { status: 409 });
      // Checked again at the last moment: the owner's agreement may have been withdrawn while the message waited.
      const agreed = msg.purpose !== 'shop_followup' || db.prepare('SELECT owner_agreed_contact AS ok FROM bookings WHERE id = ?').get(msg.booking_id)?.ok === 1;
      if (msg.purpose !== 'owner_summary' && (!agreed || db.prepare('SELECT 1 FROM contact_optouts WHERE phone = ?').get(msg.recipient))) {
        db.prepare(`UPDATE outbox SET status='rejected', decided_by=?, decided_at=datetime('now'), error='No agreement, or asked not to be contacted' WHERE id=?`).run(user.id, id);
        throw Object.assign(new Error('This person has not agreed to be contacted, or asked us to stop, so the message was not sent'), { status: 409 });
      }
      // Claim it first so a double-click cannot send twice.
      const claim = db.prepare(`UPDATE outbox SET status='approved', decided_by=?, decided_at=datetime('now')
        WHERE id=? AND status='pending_approval'`).run(user.id, id);
      if (claim.changes !== 1) throw Object.assign(new Error('Message was already decided'), { status: 409 });
      try {
        const result = await adapter.send(msg);
        if (result.status === 'sent') {
          db.prepare(`UPDATE outbox SET status='sent', sent_at=datetime('now'), provider_ref=? WHERE id=?`).run(result.providerRef, id);
        }
        return { ...db.prepare('SELECT * FROM outbox WHERE id = ?').get(id), manualLink: result.manualLink || null };
      } catch (err) {
        db.prepare(`UPDATE outbox SET status='failed', error=? WHERE id=?`).run(String(err.message).slice(0, 500), id);
        throw Object.assign(new Error(`Send failed: ${err.message}`), { status: 502 });
      }
    },
  };
}

module.exports = { makeOutbox, pickAdapter, manualAdapter, whatsappCloudAdapter, waLink };
