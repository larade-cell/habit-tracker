
OTHER MCP OPTIONS

1. Filesystem MCP
    - Gives Claude direct read/write access to files and directories
    - Lets Claude make multi-file edits across my project
    - Automates repetitive file tasks
    Reads config files, logs, and data files and acts on them in the same conversation
    - Pairs well with other MCPS

    Repository: https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem

2. Puppeteer MCP
    - Uses Google's Puppeteer library to control a Chromium browser.
    - Generates PDF snapshots of pages for documentations
    Scapes dynamic JS-rendered content that plain fetch can't handle
    - Automates repetitive browser tasks
    - Takes full-page screenshots for visual regression comparison

    Repository: https://github.com/modelcontextprotocol/servers/tree/main/src/puppeteer
    