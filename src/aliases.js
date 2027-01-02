// Other names and web addresses people use for a provider we already cover. One list, used by search
// (GET /api/guides → aliases), by /g/<name> addresses, and before a run starts, so nobody spends a run
// on a guide that exists. Names must be unambiguous: "Gmail" always means the Gmail guide, but "Google"
// alone could be many products, so search only suggests it.
export const ALIASES = Object.freeze({
  "google-gmail": { names: ["Gmail", "Google Mail", "Google Workspace", "G Suite"], sites: ["gmail.com", "mail.google.com", "google.com"] },
  "microsoft-365": { names: ["Office 365", "O365", "Microsoft Teams", "MS Teams", "Microsoft Outlook", "Outlook", "Microsoft Graph", "MSFT"], sites: ["outlook.com", "office.com", "teams.microsoft.com", "microsoft365.com"] },
  salesforce: { names: ["SFDC", "Sales Cloud"], sites: ["force.com"] },
  zoom: { names: ["Zoom Meetings"], sites: ["zoom.com"] },
  notion: { names: [], sites: ["notion.com"] },
});

const bySlug = new Map(Object.entries(ALIASES).flatMap(([slug, a]) => a.names.map((n) => [n.toLowerCase().replace(/[^a-z0-9]+/g, "-"), slug])));
/** The guide an unambiguous alias stands for ("gmail" → "google-gmail"), or null. */
export const aliasFor = (slug) => bySlug.get(slug) || null;
