/**
 * Docsector Reader — Main Entry Point
 *
 * This module exports the core configuration and utilities
 * needed to use Docsector Reader as an NPM package.
 *
 * Usage:
 *   import { createDocsector } from '@docsector/docsector-reader'
 *
 *   const docsector = createDocsector({
 *     branding: { name: 'My Project', version: 'v1.0.0', logo: '/images/logo.png' },
 *     links: { github: 'https://github.com/org/repo' },
 *     languages: [
 *       { image: '/images/flags/united-states-of-america.png', label: 'English (US)', value: 'en-US' },
 *       { image: '/images/flags/brazil.png', label: 'Português (BR)', value: 'pt-BR' }
 *     ],
 *     defaultLanguage: 'en-US'
 *   })
 */

/**
 * Create a Docsector Reader configuration object.
 *
 * @param {Object} config - User configuration
 * @param {Object} config.branding - Branding settings
 * @param {string} config.branding.logo - Logo image path (relative to public/)
 * @param {string} config.branding.name - Project name displayed in sidebar
 * @param {string} config.branding.version - Version label
 * @param {string} [config.branding.description] - Project description (used in llms.txt)
 * @param {Array<string|Object>} [config.branding.versions] - Available versions for dropdown. Current docs keep unprefixed routes; archived versions can live in src/pages/.old/<version>/ and use /<version>/ route prefixes. Version objects may set released:false/status:'draft', status:'deprecated'/deprecated:true, or badge:{label,color,textColor} for selector badges.
 * @param {Object} config.links - Sidebar links. changelog, roadmap, sponsor and explore[].url take an http(s) URL (opened in a new tab) or the path of a page of this site (opened in place, highlighted while open)
 * @param {string} [config.links.github] - GitHub repository URL
 * @param {string} [config.links.discussions] - GitHub discussions URL
 * @param {string} [config.links.chat] - Chat/Discord invite URL
 * @param {string} [config.links.email] - Contact email
 * @param {string} [config.links.changelog] - Changelog URL or page path
 * @param {string} [config.links.roadmap] - Roadmap URL or page path
 * @param {string} [config.links.sponsor] - Sponsor URL or page path (e.g. '/sponsors/', a standalone page); also the default sponsors fallback
 * @param {Array} [config.links.explore] - Related links array [{label, url}], each url a URL or page path
 * @param {Object} config.github - GitHub integration settings
 * @param {string} config.github.editBaseUrl - Base URL for "Edit on GitHub" links
 * @param {Array} config.languages - Available languages [{image, label, value}]
 * @param {string} [config.defaultLanguage='en-US'] - Default language code
 * @param {Object} [config.mcp] - MCP (Model Context Protocol) server settings
 * @param {string} config.mcp.serverName - Server name for MCP identification (e.g. 'my-docs')
 * @param {string} config.mcp.toolSuffix - Suffix for tool names (e.g. 'my_docs' → search_my_docs)
 * @param {Object} [config.linkHeaders] - Homepage Link headers for agent discovery
 * @param {boolean} [config.linkHeaders.enabled=true] - Enables homepage Link headers generation
 * @param {string|null|false} [config.linkHeaders.serviceDoc='/'] - Target URI for rel="service-doc"
 * @param {string|null|false} [config.linkHeaders.apiCatalog='/.well-known/api-catalog'] - Target URI for rel="api-catalog"
 * @param {string|null|false} [config.linkHeaders.serviceDesc='/mcp'] - Target URI for rel="service-desc" (only emitted when MCP is enabled)
 * @param {string|null|false} [config.linkHeaders.describedBy='/llms.txt'] - Target URI for rel="describedby" (only emitted when llms.txt is generated)
 * @param {Object} [config.agentSearch] - External search endpoint published to agents (meta, hidden note, llms.txt, .md pages, Link header)
 * @param {string} config.agentSearch.endpoint - Absolute http(s) URL of the search endpoint
 * @param {boolean} [config.agentSearch.enabled=true] - Set false to turn it off while keeping the section
 * @param {{name: string, content: string}} [config.agentSearch.verification] - Site-verification <meta> written into every page head
 * @param {string} [config.agentSearch.attribute='data-agent-search'] - data-* attribute marking the hidden note
 * @param {string} [config.agentSearch.title] - Link header title (default: "Search <siteUrl host>")
 * @param {Object} [config.apiCatalog] - API catalog generation settings
 * @param {boolean} [config.apiCatalog.enabled=true] - Enables generation of API catalog artifact
 * @param {string} [config.apiCatalog.path='/.well-known/api-catalog'] - Output URI path for API catalog artifact
 * @param {Array<string|{href: string}>} [config.apiCatalog.items=[]] - Additional API endpoint links to include as item relations
 * @param {Object} [config.markdownNegotiation] - Markdown content negotiation settings for agents
 * @param {boolean} [config.markdownNegotiation.enabled=true] - Enables markdown negotiation by Accept header in production runtime
 * @param {boolean} [config.markdownNegotiation.agentFallback=true] - Enables markdown fallback for known AI bot user agents when Accept is absent
 * @param {Object} [config.webBotAuth] - Web Bot Auth settings for signed bot identity
 * @param {boolean} [config.webBotAuth.enabled=false] - Enables Web Bot Auth directory publishing and response signature headers
 * @param {string} [config.webBotAuth.directoryPath='/.well-known/http-message-signatures-directory'] - Well-known URI where JWKS directory is exposed
 * @param {string} [config.webBotAuth.jwksEnv='WEB_BOT_AUTH_JWKS'] - Environment variable containing JWKS JSON
 * @param {string} [config.webBotAuth.privateJwkEnv='WEB_BOT_AUTH_PRIVATE_JWK'] - Environment variable containing private Ed25519 JWK JSON used to sign the directory response
 * @param {string} [config.webBotAuth.keyIdEnv='WEB_BOT_AUTH_KEY_ID'] - Environment variable containing signature key identifier (thumbprint or kid)
 * @param {string|null} [config.webBotAuth.keyId=null] - Optional static fallback key identifier when env var is absent
 * @param {number} [config.webBotAuth.signatureMaxAge=300] - Signature validity window in seconds for directory responses
 * @param {string} [config.webBotAuth.signatureLabel='sig1'] - Signature label used in Signature and Signature-Input headers
 * @param {Object} [config.contentSignals] - Content Signals policy for robots.txt
 * @param {boolean} [config.contentSignals.enabled=false] - Enables Content-Signal injection in robots.txt during build
 * @param {'yes'|'no'|boolean} [config.contentSignals.aiTrain='yes'] - Permission for AI model training consumption
 * @param {'yes'|'no'|boolean} [config.contentSignals.search='yes'] - Permission for AI search indexing/discovery consumption
 * @param {'yes'|'no'|boolean} [config.contentSignals.aiInput='yes'] - Permission for AI input/inference-time consumption
 * @param {string} [config.contentSignals.userAgent='*'] - Target User-agent block for directive injection
 * @param {boolean} [config.contentSignals.applyToAllBlocks=false] - When true, applies directive to every User-agent block
 * @param {Object} [config.agentSkills] - Agent Skills discovery index settings
 * @param {boolean} [config.agentSkills.enabled=false] - Enables generation of Agent Skills discovery index
 * @param {string} [config.agentSkills.path='/.well-known/agent-skills/index.json'] - Output URI path for Agent Skills index
 * @param {string} [config.agentSkills.schema='https://schemas.agentskills.io/discovery/0.2.0/schema.json'] - JSON Schema identifier for index payload
 * @param {Array<{name:string,type:'skill-md'|'archive',description:string,url:string,digest?:string}>} [config.agentSkills.skills=[]] - Skills to publish in discovery index
 * @param {Object} [config.mcpServerCard] - MCP Server Card discovery settings
 * @param {boolean} [config.mcpServerCard.enabled=false] - Enables generation of MCP Server Card discovery document
 * @param {string} [config.mcpServerCard.path='/.well-known/mcp/server-card.json'] - Output URI path for MCP Server Card
 * @param {string} [config.mcpServerCard.transportEndpoint='/mcp'] - MCP transport endpoint exposed by the server
 * @param {string} [config.mcpServerCard.transportType='streamable-http'] - Transport type label for discovery metadata
 * @param {string} [config.mcpServerCard.protocolVersion='2025-03-26'] - Protocol version advertised by the server card
 * @param {Object} [config.mcpServerCard.capabilities] - Optional capability overrides for tools/resources/prompts
 * @param {Array<Object>} [config.mcpServerCard.remotes=[]] - Optional additional remotes to include in the server card
 * @param {Object} [config.mcpServerCard.metadata] - Optional additional metadata merged into the server card payload
 * @param {Object} [config.webMcp] - WebMCP browser tools settings
 * @param {boolean} [config.webMcp.enabled=false] - Enables browser-side WebMCP tool registration on page load
 * @param {'registerTool'|'dual'} [config.webMcp.apiMode='dual'] - Registration mode: registerTool only or registerTool + provideContext fallback
 * @param {string} [config.webMcp.toolPrefix='docs'] - Prefix used to build WebMCP tool names (e.g. docs.search_docs)
 * @param {string} [config.webMcp.bridgeEndpoint='/mcp'] - Relative endpoint used to bridge search/get_page to the MCP HTTP server
 * @param {boolean} [config.webMcp.bridgeToMcp=true] - Uses MCP endpoint bridge for search/get_page tools when true
 * @param {Object} [config.webMcp.tools] - Per-tool enable flags
 * @param {boolean} [config.webMcp.tools.searchDocs=true] - Enables tool search_docs
 * @param {boolean} [config.webMcp.tools.getPage=true] - Enables tool get_page
 * @param {boolean} [config.webMcp.tools.navigateTo=true] - Enables tool navigate_to
 * @param {boolean} [config.webMcp.tools.copyCurrentPage=true] - Enables tool copy_current_page
 * @param {Object} [config.homePage] - Home page content source settings
 * @param {'local'|'remote-readme'} [config.homePage.source='local'] - Source strategy for home page markdown
 * @param {'default'|'fullwidth'|Object} [config.homePage.layout='default'] - Homepage layout preset or explicit chrome flags (e.g. `{ sidebar: false, toc: true }`)
 * @param {string|null} [config.homePage.remoteReadmeUrl=null] - Absolute URL of remote README markdown when source is remote-readme
 * @param {number} [config.homePage.timeoutMs=8000] - Timeout in milliseconds for remote README fetch during build
 * @param {boolean} [config.homePage.fallbackToLocal=true] - Fallback to local Homepage.{lang}.md when remote fetch fails
 * @param {Object} [config.header] - Main header settings; defaults live in the normalizer (src/header/config.js)
 * @param {Array<{label: string|Object, icon?: string, href?: string, children?: Array<{label: string|Object, icon?: string, href: string}>}>} [config.header.links] - Header links, centered in the header where they fit and opened from an arrow attached to the brand elsewhere; href is an http(s) URL (new tab) or the path of a page of this site (in place, highlighted while open); a link with children is a dropdown (one level)
 * @param {Object} [config.sponsors] - Sponsor logos under the Table of Contents (follow its visibility); defaults live in the normalizer
 * @param {boolean} [config.sponsors.enabled=false] - Only the boolean true enables the panel
 * @param {string|null} [config.sponsors.fallbackUrl=null] - Target of the example slots, the "Your logo here" button and the example ad; defaults to config.links.sponsor
 * @param {Array<{id: string, layout: 'wide'|'square'}>} [config.sponsors.tiers] - Tiers, highest first; 'wide' = one 3:1 logo per row, 'square' = two 1:1 logos per row
 * @param {Array<{name: string, tier: string, href: string, logo: string, logoDark?: string}>} [config.sponsors.items] - Sponsors; href must be an absolute http(s) URL
 * @param {Object} [config.ads] - Your own ad creatives above the content of every overview/showcase/vs page (never the home page)
 * @param {boolean} [config.ads.enabled=false] - Only the boolean true enables the ad; with no valid creative, an example ad points to the sponsors fallback URL
 * @param {Array<{href: string, title: string|Object, text?: string|Object, image?: string}>} [config.ads.items] - Creatives; title/text are strings or locale maps
 * @param {Object} [config.pageHistory] - Per-page git changelog drawer settings (button placed beside the ToC toggle)
 * @param {boolean} [config.pageHistory.enabled] - Auto-enabled when `github.repo` or `github.editBaseUrl` is configured; set `true`/`false` to force on or off
 * @param {number} [config.pageHistory.maxCommits=50] - Maximum number of commits stored per page file (0 = unlimited)
 * @returns {Object} Resolved Docsector configuration
 */
export function createDocsector (config = {}) {
  return {
    branding: {
      logo: '/images/logo.png',
      name: 'My Project',
      version: 'v0.0.1',
      versions: [{ id: 'v0.0.1', current: true, released: false }],
      ...config.branding
    },

    links: {
      github: null,
      discussions: null,
      chat: null,
      email: null,
      changelog: '/changelog',
      roadmap: null,
      sponsor: null,
      explore: null,
      ...config.links
    },

    github: {
      editBaseUrl: '',
      ...config.github
    },

    languages: config.languages || [
      {
        image: '/images/flags/united-states-of-america.png',
        label: 'English (US)',
        value: 'en-US'
      }
    ],

    defaultLanguage: config.defaultLanguage || 'en-US',

    mcp: config.mcp || null,

    // ? passed through as written — the defaults live in the normalizers
    //   (src/header/config.js, src/sponsors/config.js, src/ads/config.js)
    header: config.header || null,

    sponsors: config.sponsors || null,

    ads: config.ads || null,

    linkHeaders: {
      enabled: true,
      serviceDoc: '/',
      apiCatalog: '/.well-known/api-catalog',
      serviceDesc: '/mcp',
      describedBy: '/llms.txt',
      ...config.linkHeaders
    },

    // ? passed through as written — the defaults live in src/agent-search.js
    agentSearch: config.agentSearch || null,

    apiCatalog: {
      enabled: true,
      path: '/.well-known/api-catalog',
      items: [],
      ...config.apiCatalog
    },

    markdownNegotiation: {
      enabled: true,
      agentFallback: true,
      ...config.markdownNegotiation
    },

    webBotAuth: {
      enabled: false,
      directoryPath: '/.well-known/http-message-signatures-directory',
      jwksEnv: 'WEB_BOT_AUTH_JWKS',
      privateJwkEnv: 'WEB_BOT_AUTH_PRIVATE_JWK',
      keyIdEnv: 'WEB_BOT_AUTH_KEY_ID',
      keyId: null,
      signatureMaxAge: 300,
      signatureLabel: 'sig1',
      ...config.webBotAuth
    },

    contentSignals: {
      enabled: true,
      aiTrain: 'yes',
      search: 'yes',
      aiInput: 'yes',
      userAgent: '*',
      applyToAllBlocks: false,
      ...config.contentSignals
    },

    agentSkills: {
      enabled: true,
      path: '/.well-known/agent-skills/index.json',
      schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
      skills: [],
      ...config.agentSkills
    },

    mcpServerCard: {
      enabled: false,
      path: '/.well-known/mcp/server-card.json',
      transportEndpoint: '/mcp',
      transportType: 'streamable-http',
      protocolVersion: '2025-03-26',
      capabilities: null,
      remotes: [],
      metadata: null,
      ...config.mcpServerCard
    },

    webMcp: {
      enabled: false,
      apiMode: 'dual',
      toolPrefix: 'docs',
      bridgeEndpoint: '/mcp',
      bridgeToMcp: true,
      ...config.webMcp,
      tools: {
        searchDocs: true,
        getPage: true,
        navigateTo: true,
        copyCurrentPage: true,
        ...(config.webMcp?.tools || {})
      }
    },

    homePage: {
      source: 'local',
      layout: 'default',
      remoteReadmeUrl: null,
      timeoutMs: 8000,
      fallbackToLocal: true,
      ...config.homePage
    },

    // ? passed through as written — defaults live in src/page-history/client.js
    pageHistory: config.pageHistory || null
  }
}

/**
 * Define a Docsector book entry for the pages registry.
 *
 * @param {Object} config - Book configuration (id, label, icon, order, color, layout)
 * @param {Object|string} [config.color] - Tab text color settings
 * @param {string} [config.color.active] - Active tab text color token (Quasar color key, CSS var, or CSS color)
 * @param {string} [config.color.inactive] - Inactive tab text color token (Quasar color key, CSS var, or CSS color)
 * @param {string|Object} [config.layout] - Page layout preset for pages in the book (`default` or `fullwidth`)
 * @param {string|Object} [config.layouts] - Alias for `layout`, useful when passing explicit layout flags
 * @returns {Object} Normalized book definition
 */
export function defineBook (config = {}) {
  const resolvedId = typeof config.id === 'string' ? config.id : ''
  const resolvedLabel = config.label
    || (resolvedId ? `${resolvedId.charAt(0).toUpperCase()}${resolvedId.slice(1)}` : '')

  return {
    ...config,
    ...(resolvedId ? { id: resolvedId } : {}),
    ...(resolvedLabel ? { label: resolvedLabel } : {}),
    ...(config.layouts === undefined && config.layout !== undefined ? { layouts: config.layout } : {})
  }
}

/**
 * Define a Docsector page entry for the pages registry.
 *
 * @param {Object} options - Page options
 * @param {Object} options.config - Page configuration (icon, status, book, menu, subpages, link)
 * @param {string} [options.config.status] - Content status: 'done' | 'draft' | 'empty' (legacy 'new' keeps a static chip on a page with no version)
 * @param {string} [options.config.version] - Release that shipped what the page documents; the menu shows 'soon' when it is newer than the latest released docs version and 'new' in its minor
 * @param {string[]} [options.config.updated] - Releases that updated the page; the menu shows 'updated' for one in the latest released minor, else 'updating' for a future one
 * @param {Object} [options.config.link] - Optional internal navigation link (menu shortcut)
 * @param {string} options.config.link.to - Internal destination path (e.g. '/guide/getting-started/overview/')
 * @param {Object} options.data - Per-language titles { 'en-US': { title: '...' } }
 * @param {Object} [options.metadata] - Per-language search tags { tags: { 'en-US': 'terms' } }
 * @returns {Object} Page definition
 */
export function definePage (options) {
  const page = {
    config: options.config || null,
    data: options.data || {}
  }

  // ? optional blocks pass through untouched — dropping them silently made
  //   definePage() lose search tags relative to a plain object entry
  if (options.metadata !== undefined) page.metadata = options.metadata
  if (options.meta !== undefined) page.meta = options.meta
  if (options.subpageMeta !== undefined) page.subpageMeta = options.subpageMeta

  return page
}

export default { createDocsector, defineBook, definePage }
