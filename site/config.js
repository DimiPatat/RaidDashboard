// Dashboard settings. This is the only file you normally edit.
window.DASHBOARD_CONFIG = {
  // sheetId and apiKey are visible to anyone who opens this site: that is how a GitHub Pages site reads Google Sheets.
  // So the key must be restricted in Google Cloud → APIs & Services → Credentials → your key:
  //   Application restrictions → Websites → https://dimipatat.github.io/*   ·   API restrictions → Google Sheets API only.
  // Leave both empty to see the demo data.
  sheetId: "1HyO4ieI0qq5YwId6lFSjRZEUKKfjZU1q5FFE_spi7UI",   // the long text between /d/ and /edit in the sheet's address
  apiKey: "AIzaSyAvuDoCwUdp6otEXvuqzjybhrG7GlKCDYo",    // a Google API key that may only use the Google Sheets API (see README)

  guildName: "Undercover Socials",
  timezone: "Europe/Brussels",       // the time zone of the spreadsheet

  // Guild emblem in the header (and browser tab). Empty = the first letter of guildName.
  emblem: "img/emblem.webp",
  // Raid times in the sheet's time zone, for the "Next raid in 2d 4h" countdown on the Overview ("start-end", 24 h clock).
  // ← CHECK THESE: they are an example, not read from the sheet.
  raidTimes: { monday: "20:00-23:00", wednesday: "20:00-23:00" },
  // Folder name under themes/ — switch this when a new raid tier starts.
 // theme: "venomous-abyss",
 theme: "worldcore",

  // How often an open dashboard reads the sheet again (minutes, 0 = never).
  refreshMinutes: 10,

  // The Attendance tab also lists nights that have not happened yet. false = the dashboard leaves them out.
  countUpcomingNights: false,

  // Officer view / raider view. Officers open the site once with ?officer=YOUR-KEY; raiders only see raiderPages.
  // officerKeyHash = SHA-256 of your officer key (lower-case hex), never the key itself. Empty = everybody sees every page.
  // Pages: "overview", "calendar", "roster", "attendance", "groups", "logs"
  access: {
    officerKeyHash: "288bd77372770e1314587bc2a6dea395d2d8b1b3230c2bc67204180ea9ee4e2b",   // ← PUT YOUR OWN HASH BACK HERE
    raiderPages: ["overview", "calendar", "groups", "logs"],
  },
  // Only change these if you renamed a tab in the sheet.
  tabs: {
    monday: "Monday", wednesday: "Wednesday", attendance: "Attendance", calendar: "Calendar", skip: "Skip dates",
    mondayGroups: "Monday Groups", wednesdayGroups: "Wednesday Groups", bossProgress: "Boss progress", wcl: "WCL data", roster: "Roster",
    alts: "Alts", bossInfo: "Boss info",   // optional tabs: no warning when they do not exist
  },

  // Raider.IO links on the Roster page: https://raider.io/characters/<region>/<realm>/<character>
  raiderIo: {
    region: "eu",
    realm: "silvermoon",   // used for every character that is not in the list below
    // (accents and capitals are ignored) and linked with the exact name and the realm from this list.
    // To add a character, add a line "Name-Realm"; the realm can be written like TarrenMill, Tarren Mill or tarren-mill.
    characters: [
      "Alluviel-Silvermoon",
      "Awaki-Silvermoon",
      "Boyshole-Kazzak",
      "Bulzwei-Amanthul",
      "Dahaka-TwistingNether",
      "Dibytron-Ravencrest",
      "Dimimonk-Magtheridon",
      "Discoräven-Ragnaros",
      "Drdaroou-Draenor",
      "Dundo-TarrenMill",
      "Elräkningen-ArgentDawn",
      "Huntleey-Silvermoon",
      "Illidarw-TarrenMill",
      "Jonklastio-TarrenMill",
      "Júnè-Blackrock",
      "Lauwkiy-Draenor",
      "Ludidoktor-Sylvanas",
      "Milloyfel-TarrenMill",
      "Morgadö-Silvermoon",
      "Nargyla-Outland",
      "Shaldrasiil-Magtheridon",
      "Smackemhard-Magtheridon",
      "Smoofall-Kazzak",
      "Sparklly-TarrenMill",
      "Therenalas-TarrenMill",
      "Zyco-Draenor",
    ],



    // Optional: force a realm for one character (wins over everything above), e.g. { "Spacedoc": "tarren-mill" }
    realms: {},
  },
};
