// Dashboard settings. This is the only file you normally edit.
window.DASHBOARD_CONFIG = {
  // The Google Sheet to read. Leave sheetId or apiKey empty to see the demo data instead.
  sheetId: "1HyO4ieI0qq5YwId6lFSjRZEUKKfjZU1q5FFE_spi7UI",   // the long text between /d/ and /edit in the sheet's address
  apiKey: "AIzaSyAvuDoCwUdp6otEXvuqzjybhrG7GlKCDYo",    // a Google API key that may only use the Google Sheets API (see README)

  guildName: "Undercover Socials",
  timezone: "Europe/Brussels",       // the time zone of the spreadsheet

  // Folder name under themes/ — switch this when a new raid tier starts.
  theme: "venomous-abyss",

  // How often an open dashboard reads the sheet again (minutes, 0 = never).
  refreshMinutes: 10,

  // The Attendance tab also lists nights that have not happened yet. false = the dashboard leaves them out.
  countUpcomingNights: false,

  // Only change these if you renamed a tab in the sheet.
  tabs: {
    monday: "Monday", wednesday: "Wednesday", attendance: "Attendance", calendar: "Calendar", skip: "Skip dates",
    mondayGroups: "Monday Groups", wednesdayGroups: "Wednesday Groups", bossProgress: "Boss progress", wcl: "WCL data", roster: "Roster",
  },
};
