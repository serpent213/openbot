import { useState } from "react";
import { notifySave } from "../lib/saveNotifications";
import { deleteSavedDrafts, savesDrafts, setSavesDrafts } from "../lib/draftStorage";
import { Button, Card, Hint, SectionTitle } from "./ui";

export default function DraftSettings() {
  const [enabled, setEnabled] = useState(savesDrafts);
  return <Card className="space-y-3">
    <SectionTitle>Local text drafts</SectionTitle>
    <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} onChange={(e) => {
      try { setSavesDrafts(e.target.checked); setEnabled(e.target.checked); notifySave("Draft preference saved"); }
      catch { notifySave("Could not update browser storage. Check browser settings; saved drafts may remain.", "error"); }
    }} /> Save text drafts on this device</label>
    <Hint>Plaintext in this browser, not encrypted or synced. Up to 20 drafts (64,000 characters each), expiring after seven days. Images are not saved. Disable on shared devices or when composing secrets. No messages are sent automatically.</Hint>
    <div><Button variant="danger" onClick={() => {
      if (!confirm("Delete every text draft saved in this browser?")) return;
      if (deleteSavedDrafts()) notifySave("Saved drafts deleted. Text already open in an editor stays until you clear or close it.");
      else notifySave("Could not delete saved drafts. Clear this site's storage in browser settings.", "error");
    }}>Delete saved drafts</Button></div>
  </Card>;
}
