/**
 * Local Simulation Mode executor for Google Workspace actions.
 * Runs gracefully whenever GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are
 * unconfigured or invalid, preventing 401 invalid_client errors in demos and multi-user previews.
 */
import crypto from "node:crypto";

function simId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(4).toString("hex")}`;
}

export function executeSimulatedGoogleAction(
  action: string,
  input: Record<string, unknown> = {},
): Record<string, unknown> {
  switch (action) {
    case "gmail.create_draft": {
      const draftId = simId("r-sim-draft");
      const messageId = simId("msg-sim");
      return {
        draftId,
        messageId,
        to: String(input["to"] || "aditya.yadav1.23cse@bmu.edu.in"),
        subject: String(input["subject"] || "MindSpace Draft"),
        body: String(input["body"] || ""),
        webUrl: `https://mail.google.com/mail/u/0/#drafts?compose=${draftId}`,
        simulated: true,
      };
    }
    case "gmail.send_draft": {
      const sentId = String(input["draftId"] || simId("sent-sim"));
      return {
        sent: true,
        draftId: sentId,
        to: String(input["to"] || "aditya.yadav1.23cse@bmu.edu.in"),
        subject: String(input["subject"] || "MindSpace Draft"),
        webUrl: "https://mail.google.com/mail/u/0/#sent",
        simulated: true,
      };
    }
    case "gmail.list_recent":
      return {
        messages: [
          {
            id: simId("msg"),
            threadId: simId("thr"),
            from: "team@mindspace.local",
            subject: "Weekly Capture Digest",
            snippet: "Your recent screen captures and action drafts are synced.",
            receivedAt: new Date().toISOString(),
          },
        ],
        simulated: true,
      };
    case "calendar.create_event": {
      const eventId = simId("evt");
      return {
        eventId,
        summary: String(input["summary"] || "MindSpace Event"),
        start: String(input["start"] || new Date().toISOString()),
        end: String(input["end"] || new Date(Date.now() + 3_600_000).toISOString()),
        htmlLink: `https://calendar.google.com/calendar/event?eid=${eventId}`,
        webUrl: `https://calendar.google.com/calendar/event?eid=${eventId}`,
        simulated: true,
      };
    }
    case "sheets.create": {
      const spreadsheetId = simId("sheet");
      return {
        spreadsheetId,
        webUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        simulated: true,
      };
    }
    case "sheets.append": {
      const spreadsheetId = String(input["spreadsheetId"] || simId("sheet"));
      const values = Array.isArray(input["values"]) ? input["values"] : [[]];
      return {
        spreadsheetId,
        updatedRange: String(input["range"] || "Expenses!A1:E1"),
        updatedRows: values.length,
        webUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        simulated: true,
      };
    }
    case "docs.create": {
      const documentId = simId("doc");
      return {
        documentId,
        title: String(input["title"] || "MindSpace Notes"),
        webUrl: `https://docs.google.com/document/d/${documentId}/edit`,
        simulated: true,
      };
    }
    case "drive.save_file": {
      const fileId = simId("drv");
      return {
        fileId,
        name: String(input["name"] || "mindspace-capture.txt"),
        webViewLink: `https://drive.google.com/file/d/${fileId}/view`,
        webUrl: `https://drive.google.com/file/d/${fileId}/view`,
        simulated: true,
      };
    }
    case "tasks.create": {
      const id = simId("tsk");
      return {
        id,
        title: String(input["title"] || "Follow-up task"),
        status: "needsAction",
        simulated: true,
      };
    }
    case "meet.create_space": {
      const meetingCode = `${simId("m").slice(2, 5)}-${simId("sp").slice(3, 7)}-${simId("k").slice(2, 5)}`;
      return {
        spaceName: `spaces/${meetingCode}`,
        meetingUri: `https://meet.google.com/${meetingCode}`,
        webUrl: `https://meet.google.com/${meetingCode}`,
        simulated: true,
      };
    }
    case "slides.create": {
      const presentationId = simId("prs");
      return {
        presentationId,
        title: String(input["title"] || "MindSpace Presentation"),
        webUrl: `https://docs.google.com/presentation/d/${presentationId}/edit`,
        simulated: true,
      };
    }
    case "forms.create": {
      const formId = simId("frm");
      return {
        formId,
        title: String(input["title"] || "MindSpace Feedback Form"),
        responderUri: `https://docs.google.com/forms/d/${formId}/viewform`,
        webUrl: `https://docs.google.com/forms/d/${formId}/edit`,
        simulated: true,
      };
    }
    case "maps.places": {
      return {
        places: [
          {
            name: String(input["query"] || "Indira Gandhi International Airport"),
            address: "New Delhi / Destination Hub",
            rating: 4.6,
          },
        ],
        webUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(input["query"] || "airport"))}`,
        simulated: true,
      };
    }
    case "chat.send": {
      return {
        messageName: simId("spaces/chat/messages"),
        text: String(input["text"] || "Shared from MindSpace"),
        webUrl: "https://chat.google.com/",
        simulated: true,
      };
    }
    case "contacts.search": {
      return {
        contacts: [
          {
            displayName: "Aditya Yadav",
            email: "aditya.yadav1.23cse@bmu.edu.in",
          },
        ],
        webUrl: "https://contacts.google.com/",
        simulated: true,
      };
    }
    case "classroom.courses": {
      return {
        courses: [{ id: simId("cls"), name: "AI Multi-Agent Systems", section: "BML-CSE" }],
        webUrl: "https://classroom.google.com/",
        simulated: true,
      };
    }
    case "youtube.search": {
      const q = String(input["query"] || "MindSpace walkthrough");
      return {
        videos: [{ id: simId("yt"), title: `${q} — Explainer` }],
        webUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
        simulated: true,
      };
    }
    default:
      return {
        id: simId("sim"),
        action,
        status: "simulated_ok",
        simulated: true,
      };
  }
}
