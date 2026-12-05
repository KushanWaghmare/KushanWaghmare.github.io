// Pre-renders full semantic HTML into each page for SEO and fast initial paint.
const fs = require("fs");
const path = require("path");
const root = __dirname;
const dataCode = fs.readFileSync(path.join(root, "shared", "data.js"), "utf8");
const SITE = new Function(dataCode + "\nreturn SITE;")();
const { SLIDE_SIMS } = require(path.join(root, "shared", "simulations", "canvas2d", "slides.js"));

const { isDeepStrictEqual: deepEqual } = require("util");

// Check that every Phase 1, Phase 2, and Phase 3 slide is registered in SLIDE_SIMS and unique
const keys = Object.keys(SITE.domains);
const phase1Keys = [
    "hub:intro",
    "hub:domain-math",
    "hub:domain-physics",
    "hub:domain-datascience",
    "hub:domain-quant",
    "hub:domain-cs",
    "hub:contact"
];
for (const k of keys) {
    phase1Keys.push(`domain:${k}:0`);
    phase1Keys.push(`domain:${k}:1`);
    phase1Keys.push(`domain:${k}:2`);
    phase1Keys.push(`domain:${k}:3`);
}

const phase2Keys = [
    "project-index:hero"
];
for (const p of SITE.projects) {
    phase2Keys.push(`project:${p.id}:hero`);
    phase2Keys.push(`project:${p.id}:overview`);
    phase2Keys.push(`project:${p.id}:arch`);
    phase2Keys.push(`project:${p.id}:math`);
    phase2Keys.push(`project:${p.id}:nav`);
}

const phase3Keys = [
    "papers-index:hero",
    "papers-index:contact",
    "courses-index:hero",
    "courses-index:contact",
    "track:iitm-datascience",
    "track:physics-curriculum",
    "track:advanced-quant-systems"
];
for (const p of SITE.papers) {
    phase3Keys.push(`paper:${p.id}:hero`);
    phase3Keys.push(`paper:${p.id}:theory`);
    phase3Keys.push(`paper:${p.id}:cite`);
}

const allSlideKeys = [...phase1Keys, ...phase2Keys, ...phase3Keys];

for (const k of allSlideKeys) {
    if (!SLIDE_SIMS[k]) {
        throw new Error(`Missing SLIDE_SIMS entry for required slide: "${k}"`);
    }
    if (!SLIDE_SIMS[k].engine) {
        throw new Error(`Slide "${k}" has no engine defined in SLIDE_SIMS`);
    }
}

// Hub domain preview must equal the domain page's first slide
for (const k of keys) {
    const hubKey = `hub:domain-${k}`;
    const domKey = `domain:${k}:0`;
    const h = SLIDE_SIMS[hubKey], d = SLIDE_SIMS[domKey];
    if (h.engine !== d.engine || !deepEqual(h.params, d.params)) {
        throw new Error(`Hub domain preview "${hubKey}" does not match domain first slide "${domKey}"`);
    }
}

// Pairwise uniqueness check across all registered slides
for (let i = 0; i < allSlideKeys.length; i++) {
    const keyA = allSlideKeys[i];
    const itemA = SLIDE_SIMS[keyA];
    for (let j = i + 1; j < allSlideKeys.length; j++) {
        const keyB = allSlideKeys[j];
        const itemB = SLIDE_SIMS[keyB];

        const isHubPreviewMatch = (
            (keyA === `hub:domain-${keyB.split(":")[1]}` && keyB === `domain:${keyB.split(":")[1]}:0`) ||
            (keyB === `hub:domain-${keyA.split(":")[1]}` && keyA === `domain:${keyA.split(":")[1]}:0`)
        );
        if (isHubPreviewMatch) continue;

        if (itemA.engine === itemB.engine && deepEqual(itemA.params, itemB.params)) {
            throw new Error(`Duplicate simulation detected: slides "${keyA}" and "${keyB}" both share engine "${itemA.engine}" with identical parameters ${JSON.stringify(itemA.params)}`);
        }
    }
}
console.log(`Verified ${allSlideKeys.length} unique slide simulations across all pages in SLIDE_SIMS.`);

const pad = (n) => String(n + 1).padStart(2, "0");
const list = (key) => SITE.projects.filter((p) => p.domain === key);
const tags = (a) => a.map((t) => `<span class="tag">${t}</span>`).join("");

const VEC = ["right", "left", "bottom", "top", "right"];
const hubPage = () => `
        <section class="snap-section hero" id="intro" data-domain="hub" data-sim="hub:intro" data-enter="zoom" style="--a:var(--rgb-hub)">
            <div class="snap-inner">
                <h1 data-hero>Kushan<br>Waghmare</h1>
            </div>
            <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["hub:intro"].caption}</div>
            <a class="snap-cue" href="#domain-math">Scroll to explore domains</a>
        </section>

        ${keys.map((k, i) => {
            const d = SITE.domains[k], ps = list(k);
            const nextKey = keys[i + 1] ? `domain-${keys[i + 1]}` : "about-contact";
            const nextLabel = keys[i + 1] ? `Next: ${SITE.domains[keys[i + 1]].name}` : "Next: About &amp; Contact";
            return `
        <section class="snap-section domain-snap" id="domain-${k}" data-domain="${k}" data-sim="hub:domain-${k}" data-enter="${VEC[i]}" style="--a:var(--rgb-${k})">
            <div class="snap-inner">
                <h2 class="snap-title" data-reveal>${d.name}</h2>
                <p class="lead snap-lead" data-reveal>${d.blurb}</p>
                <div class="hero-eq glass snap-eq" data-reveal><div class="eq-body">$$${d.eq}$$</div>${d.eqCaption ? `<div class="eq-caption">$$${d.eqCaption}$$</div>` : ""}</div>
                <div class="snap-actions" data-reveal>
                    <a href="${d.file}" class="snap-cta-btn glass" style="--a:var(--rgb-${k})">
                        <span>Explore ${d.name} Section</span>
                        <span class="arr">→</span>
                    </a>
                </div>
            </div>
            <div class="sim-tag" aria-hidden="true">${k === "math" ? "Conformal Map · ζ(½ + 14.1347i) = 0 · Click for 3D analysis" : SLIDE_SIMS[`hub:domain-${k}`].caption}</div>
            <a class="snap-cue" href="#${nextKey}">${nextLabel}</a>
        </section>`;
        }).join("")}

        <section class="snap-section about-contact-section" id="about-contact" data-domain="contact" data-sim="hub:contact" data-enter="top" style="--a:var(--rgb-contact)">
            <div class="snap-inner">
                <div class="section-head" data-reveal><h2>About &amp; Profile</h2></div>
                <div class="two-col">
                    <div data-reveal>
                        <p class="lead">I work where data science, quantitative finance and physics overlap: stochastic models for markets, symplectic integrators for mechanics, compilers and hardware for the machines that run them.</p>
                        <div class="tags">${tags(["Python", "C", "Java", "SQL", "Machine Learning", "Options Pricing", "Statistical Arbitrage", "LLVM", "Pandas", "Git"])}</div>
                    </div>
                    <div class="edu" data-reveal>
                        <a href="courses.html" class="glass edu-link"><strong>Indian Institute of Technology Madras</strong><span>Bachelor of Science in Data Science · 2023 – 2027</span><span class="edu-cue">Coursework &amp; Syllabi →</span></a>
                        <a href="courses.html" class="glass edu-link"><strong>Vidya Bharati Mahavidyalaya</strong><span>Bachelor of Science in Physics · 2025 – 2028</span><span class="edu-cue">Coursework &amp; Syllabi →</span></a>
                    </div>
                </div>
                ${contactSection()}
            </div>
        </section>`;

const contactSection = () => `
        <div class="contact-card glass" data-reveal>
            <div class="contact-header">
                <span class="contact-status"><span class="status-dot"></span> Open to quant, ML &amp; systems research</span>
                <h3 class="contact-title">Get in touch</h3>
                <p class="contact-lead">For research collaborations, quantitative modelling, or systems engineering roles, email directly or review my code and publications below.</p>
            </div>
            <div class="contact-grid">
                <div class="contact-item">
                    <span class="contact-label">Direct Email</span>
                    <a href="mailto:kushanwaghmare@gmail.com" class="contact-value">kushanwaghmare@gmail.com</a>
                    <button type="button" class="copy-btn pill" data-copy="kushanwaghmare@gmail.com" aria-label="Copy email address to clipboard">
                        <span class="copy-icon">⎘</span> <span class="copy-text">Copy Email</span>
                    </button>
                </div>
                <div class="contact-item">
                    <span class="contact-label">Code Repositories</span>
                    <a href="https://github.com/KushanWaghmare" target="_blank" rel="noopener" class="contact-value">github.com/KushanWaghmare</a>
                    <a href="https://github.com/KushanWaghmare" target="_blank" rel="noopener" class="pill">View GitHub →</a>
                </div>
                <div class="contact-item">
                    <span class="contact-label">Academic Identity</span>
                    <a href="https://orcid.org/0009-0002-1842-8921" target="_blank" rel="noopener" class="contact-value">0009-0002-1842-8921</a>
                    <a href="https://orcid.org/0009-0002-1842-8921" target="_blank" rel="noopener" class="pill">ORCID Record →</a>
                </div>
                <div class="contact-item">
                    <span class="contact-label">Security &amp; Encryption</span>
                    <span class="contact-value contact-value--mono">4A8F 2B10 9D17 38E4 C901 88A2</span>
                    <span class="pill pill--muted">GPG Verified</span>
                </div>
            </div>
            <div class="kw-footer-bar"><span>© Kushan Waghmare · Figure-8 Three-Body Stage</span><a href="#intro" class="pill kw-back-top">↑ Warp to Top</a></div>
        </div>`;

const domainPage = (key) => {
    const d = SITE.domains[key], ps = list(key);
    const domainIdx = keys.indexOf(key);
    return `
    ${ps.map((p, i) => {
        const nextTarget = ps[i + 1] ? `#proj-${ps[i + 1].id}` : "#domain-explore";
        const nextLabel = ps[i + 1] ? `Next: ${ps[i + 1].title}` : "Next: Explore other domains";
        const eq = p.slideEq || ((p.math && p.math[0] && p.math[0].eq) ? p.math[0].eq : d.eq);
        const slideKey = `domain:${key}:${i + 1}`;
        const isFirst = (i === 0);
        const attr = isFirst ? "data-hero" : "data-reveal";
        return `
    <section class="snap-section project-snap${isFirst ? ' hero' : ''}" id="proj-${p.id}" data-domain="${key}" data-sim="${slideKey}">
        <div class="snap-inner">
            <div class="crumbs" ${attr}><a href="index.html">Home</a> / <span>${d.name}</span> · Project 0${i + 1} of 0${ps.length}</div>
            <h${isFirst ? "1" : "2"} class="snap-title" ${attr}>${p.title}</h${isFirst ? "1" : "2"}>
            <p class="lead snap-lead" ${attr}>${p.summary}</p>
            <div class="hero-eq glass snap-eq" ${attr}>$$${eq}$$</div>
            <div class="snap-projects" ${attr}>
                <span class="snap-proj-label">Architecture:</span>
                ${p.tags.map(t => `<span class="snap-proj-pill glass"><strong>${t}</strong></span>`).join("")}
                <span class="tag-status">${p.status}</span>
            </div>
            <div class="snap-actions" ${attr}>
                <a href="project.html?p=${p.id}" class="snap-cta-btn glass">
                    <span>Read Deep-Dive &amp; Architecture</span>
                    <span class="arr">→</span>
                </a>
                <span class="snap-count">${p.arch ? p.arch.length : 4} core subsystems</span>
            </div>
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS[slideKey].caption}</div>
        <a class="snap-cue" href="${nextTarget}">${nextLabel}</a>
    </section>`;
    }).join("")}

    <section class="snap-section about-contact-section" id="domain-explore" data-domain="contact" data-sim="domain:${key}:${ps.length + 1}" style="--a:var(--rgb-contact)">
        <div class="snap-inner">
            <div class="section-head" data-reveal><span class="idx">${String(ps.length + 1).padStart(2, "0")}</span><h2>Explore Other Domains</h2></div>
            <p class="lead" data-reveal style="margin-bottom:28px">Navigate through other core domains of mathematical modelling, physics simulations, stochastic calculus, and machine systems.</p>
            <div class="pills" data-reveal style="margin-bottom:36px">
                ${keys.filter(k => k !== key).map(k => `
                <a class="pill" style="--a:var(--rgb-${k})" href="${SITE.domains[k].file}">${SITE.domains[k].name} →</a>`).join("")}
                <a class="pill" href="index.html">← Back to Hub</a>
            </div>
            ${contactSection()}
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS[`domain:${key}:${ps.length + 1}`].caption}</div>
    </section>`;
};

const projectIndexPage = () => {
    return `
    <section class="snap-section hero" id="proj-index-hero" data-domain="hub" data-sim="project-index:hero">
        <div class="snap-inner">
            <div class="crumbs" data-hero><a href="index.html">Home</a> / Projects</div>
            <h1 data-hero>Selected Projects</h1>
            <p class="lead" data-hero>Deep-dives into systems architecture, stochastic models and mathematical foundations across all 5 domains.</p>
            <div class="snap-jump-pills" data-hero>
                <span class="snap-jump-label">Jump to domain:</span>
                ${keys.map((k) => `<a href="${SITE.domains[k].file}" class="pill jump-pill" style="--a:var(--rgb-${k})">${SITE.domains[k].name}</a>`).join("")}
            </div>
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["project-index:hero"].caption}</div>
        <a class="snap-cue" href="#proj-${SITE.projects[0].id}">Scroll to projects</a>
    </section>

    ${SITE.projects.map((p, i) => {
        const d = SITE.domains[p.domain];
        const nextTarget = SITE.projects[i + 1] ? `#proj-${SITE.projects[i + 1].id}` : "#proj-index-hero";
        const nextLabel = SITE.projects[i + 1] ? `Next: ${SITE.projects[i + 1].title}` : "Back to top";
        const eq = p.slideEq || ((p.math && p.math[0] && p.math[0].eq) ? p.math[0].eq : d.eq);
        const simKey = `project:${p.id}:hero`;
        return `
    <section class="snap-section project-snap" id="proj-${p.id}" data-domain="${p.domain}" data-sim="${simKey}" style="--a:var(--rgb-${p.domain})">
        <div class="snap-inner">
            <h2 class="snap-title" data-reveal>${p.title}</h2>
            <p class="lead snap-lead" data-reveal>${p.summary}</p>
            <div class="hero-eq glass snap-eq" data-reveal>$$${eq}$$</div>
            <div class="snap-projects" data-reveal>
                <span class="snap-proj-label">Architecture:</span>
                ${p.tags.map(t => `<span class="snap-proj-pill glass"><strong>${t}</strong></span>`).join("")}
                <span class="tag-status">${p.status}</span>
            </div>
            <div class="snap-actions" data-reveal>
                <a href="project.html?p=${p.id}" class="snap-cta-btn glass" style="--a:var(--rgb-${p.domain})">
                    <span>Read Deep-Dive &amp; Architecture</span>
                    <span class="arr">→</span>
                </a>
                <span class="snap-count">${p.arch ? p.arch.length : 4} core subsystems</span>
            </div>
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS[simKey].caption}</div>
        <a class="snap-cue" href="${nextTarget}">${nextLabel}</a>
    </section>`;
    }).join("")}
    `;
};

const papersPage = () => {
    const papers = SITE.papers || [];
    return `
    <section class="snap-section hero" id="papers-hero" data-domain="papers" data-sim="papers-index:hero" style="--a:var(--rgb-papers)">
        <div class="snap-inner">
            <div class="crumbs" data-hero><a href="index.html">Home</a> / Research Papers</div>
            <h1 data-hero>Research Papers</h1>
            <p class="lead" data-hero>Preprints, working papers and formal research reports spanning statistical learning theory, non-equilibrium Langevin dynamics, quantitative market microstructure, and symplectic numerical integrators.</p>
            <div class="hero-eq glass" data-hero>$$\\frac{\\partial p(\\boldsymbol\\theta, t)}{\\partial t}=\\nabla_{\\boldsymbol\\theta}\\cdot\\Big(\\nabla_{\\boldsymbol\\theta} L(\\boldsymbol\\theta)\\,p(\\boldsymbol\\theta, t)+D\\,\\nabla_{\\boldsymbol\\theta} p(\\boldsymbol\\theta, t)\\Big)$$</div>
            <div class="snap-jump-pills" data-hero>
                <span class="snap-jump-label">Selected papers:</span>
                ${papers.map((p) => `<a href="#paper-${p.id}" class="pill jump-pill" style="--a:var(--rgb-papers)"><strong>${p.short || p.title}</strong></a>`).join("")}
            </div>
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["papers-index:hero"].caption}</div>
        <a class="snap-cue" href="#paper-${papers[0].id}">Scroll to research papers</a>
    </section>

    ${papers.map((p, i) => {
        const nextTarget = papers[i + 1] ? `#paper-${papers[i + 1].id}` : "#papers-contact";
        const nextLabel = papers[i + 1] ? `Next: ${papers[i + 1].short || papers[i + 1].title}` : "Next: Collaboration & Contact";
        const d = SITE.domains[p.domain];
        return `
    <section class="snap-section project-snap" id="paper-${p.id}" data-domain="papers" data-sim="paper:${p.id}:hero" style="--a:var(--rgb-papers)">
        <div class="snap-inner" style="max-width:880px">
            <h2 class="snap-title" data-reveal style="font-size:clamp(26px, 3.6vw, 48px);line-height:1.16">
                <a href="paper.html?p=${p.id}" style="color:inherit;text-decoration:none">${p.title}</a>
            </h2>
            <div class="paper-meta" data-reveal>
                <span class="venue">${p.venue}</span>
                <span>·</span>
                <span>${p.authors}</span>
                <span class="tag-status">${p.status}</span>
            </div>
            <p class="lead snap-lead" data-reveal style="margin-top:14px">${p.summary}</p>
            <div class="snap-projects" data-reveal style="margin-top:16px">
                <span class="snap-proj-label">Topics:</span>
                ${p.tags.map(t => `<span class="snap-proj-pill glass"><strong>${t}</strong></span>`).join("")}
            </div>
            <div class="snap-actions" data-reveal style="margin-top:22px">
                <a href="paper.html?p=${p.id}" class="snap-cta-btn glass" style="--a:var(--rgb-papers)">
                    <span>Read Paper &amp; Detailed Abstract</span>
                    <span class="arr">→</span>
                </a>
                <span class="snap-count">${p.venue} · ${p.year}</span>
            </div>
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["paper:" + p.id + ":hero"].caption}</div>
        <a class="snap-cue" href="${nextTarget}">${nextLabel}</a>
    </section>`;
    }).join("")}

    <section class="snap-section about-contact-section" id="papers-contact" data-domain="contact" data-sim="papers-index:contact" style="--a:var(--rgb-contact)">
        <div class="snap-inner">
            <div class="section-head" data-reveal><span class="idx">${String(papers.length + 1).padStart(2, "0")}</span><h2>Research Enquiries &amp; Collaboration</h2></div>
            <p class="lead" data-reveal style="margin-bottom:28px">Interested in co-authorship, paper review, or expanding theoretical derivations into production systems? Get in touch directly.</p>
            <div class="pills" data-reveal style="margin-bottom:36px">
                <a class="pill" href="courses.html">View Academic Coursework →</a>
                <a class="pill" href="index.html">← Back to Portfolio Hub</a>
            </div>
            ${contactSection()}
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["papers-index:contact"].caption}</div>
    </section>`;
};

const paperDetailPage = (p) => {
    const d = SITE.domains[p.domain] || { name: "Data Science", file: "datascience.html" };
    const papers = SITE.papers || [];
    const i = papers.findIndex((x) => x.id === p.id);
    const prev = i > 0 ? papers[i - 1] : null;
    const next = i >= 0 && i < papers.length - 1 ? papers[i + 1] : null;
    return `
    <section class="snap-section hero" id="paper-hero" data-domain="papers" data-sim="paper:${p.id}:hero" style="--a:var(--rgb-papers)">
        <div class="snap-inner" style="max-width:980px">
            <div class="crumbs" data-hero><a href="index.html">Home</a> / <a href="papers.html">Research Papers</a> / <span>${p.short || p.title}</span></div>
            <h1 data-hero style="font-size:clamp(24px, 3.2vw, 42px);line-height:1.2;max-width:980px">${p.title}</h1>
            <div class="paper-meta" data-hero>
                <span class="venue">${p.venue}</span>
                <span>·</span>
                <span>${p.authors}</span>
                <span class="tag-status">${p.status}</span>
            </div>
            <div class="snap-overview-card glass" data-hero style="padding:20px 26px;margin-top:14px;max-width:980px">
                <div class="paper-section-tag" style="margin-bottom:8px">Executive Abstract</div>
                <p style="font-size:15px;line-height:1.75;color:var(--fg);margin:0">${p.abstract}</p>
            </div>
            <div class="snap-actions" data-hero style="margin-top:16px">
                <a href="#paper-theory" class="snap-cta-btn glass" style="--a:var(--rgb-papers)">
                    <span>Inspect Mathematical Formulation &amp; Proofs</span>
                    <span class="arr">↓</span>
                </a>
                <button type="button" class="copy-btn pill" data-copy="${p.bibtex.replace(/"/g, '&quot;')}" aria-label="Copy BibTeX Citation">
                    <span class="copy-icon">⎘</span> <span class="copy-text">Copy BibTeX</span>
                </button>
                <a href="papers.html" class="pill">← All Papers</a>
            </div>
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["paper:" + p.id + ":hero"].caption}</div>
        <a class="snap-cue" href="#paper-theory">Next: Formulation &amp; Proofs</a>
    </section>

    <section class="snap-section project-snap" id="paper-theory" data-domain="papers" data-sim="paper:${p.id}:theory" style="--a:var(--rgb-papers)">
        <div class="snap-inner" style="max-width:980px">
            <h2 class="snap-title" data-reveal style="font-size:clamp(24px, 3.2vw, 42px)">Analytical Model &amp; Core Contributions</h2>
            <div class="snap-overview-card glass" data-reveal style="padding:20px 26px;max-width:980px">
                <div class="paper-section-tag" style="margin-bottom:6px">Governing Analytical Model · ${p.venue}</div>
                <div class="hero-eq glass snap-eq" style="align-self:stretch;padding:14px 20px;margin:8px 0;font-size:1.05rem">$$${p.eq}$$</div>
                <p style="color:var(--muted);font-size:13.5px;margin:4px 0 0">Continuous-time formulation derived in <strong>${p.venue}</strong> (${p.year}), proving asymptotic convergence and spectral bounds.</p>
            </div>
            <ol class="snap-arch-grid" data-reveal style="max-width:980px;margin-top:16px">
                ${p.highlights.map(([n, t]) => `<li class="glass"><strong>${n}</strong><span>${t}</span></li>`).join("")}
            </ol>
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["paper:" + p.id + ":theory"].caption}</div>
        <a class="snap-cue" href="#paper-cite">Next: Citation &amp; Related Papers</a>
    </section>

    <section class="snap-section about-contact-section" id="paper-cite" data-domain="papers" data-sim="paper:${p.id}:cite" style="--a:var(--rgb-papers)">
        <div class="snap-inner" style="max-width:980px">
            <div class="section-head" data-reveal><span class="idx">02</span><h2>Citation, Code &amp; Sibling Papers</h2></div>
            <p class="lead" data-reveal style="margin-bottom:16px">Official academic reference citation for LaTeX publications, along with sibling deep-dives across research domains.</p>
            <div class="contact-card glass" data-reveal style="padding:22px 28px;max-width:980px">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
                    <span class="contact-status"><span class="status-dot"></span> BibTeX Citation Record · LaTeX</span>
                    <button type="button" class="copy-btn snap-cta-btn glass" style="--a:var(--rgb-papers)" data-copy="${p.bibtex.replace(/"/g, '&quot;')}" aria-label="Copy BibTeX Citation">
                        <span class="copy-icon">⎘</span> <span class="copy-text">Copy BibTeX</span>
                    </button>
                </div>
                <pre class="eq glass" style="padding:14px 18px;border-radius:10px;font-family:var(--mono);font-size:12px;color:var(--fg);overflow-x:auto;white-space:pre;margin:10px 0"><code>${p.bibtex}</code></pre>
                <div class="pn snap-nav-grid" style="margin-top:14px;margin-bottom:14px">
                    ${prev ? `
                    <a class="card glass" href="paper.html?p=${prev.id}">
                        <span class="no">← Previous Paper</span>
                        <h3 style="font-size:15px;line-height:1.25">${prev.title}</h3>
                        <p style="font-size:12.5px">${prev.summary}</p>
                        <span class="go">Read paper deep-dive</span>
                    </a>` : ""}
                    ${next ? `
                    <a class="card glass" href="paper.html?p=${next.id}">
                        <span class="no">Next Paper →</span>
                        <h3 style="font-size:15px;line-height:1.25">${next.title}</h3>
                        <p style="font-size:12.5px">${next.summary}</p>
                        <span class="go">Read paper deep-dive</span>
                    </a>` : ""}
                </div>
                <div class="pills" style="margin-top:14px">
                    <a class="pill" href="papers.html">← All Research Papers</a>
                    <a class="pill" href="${d.file}">Explore ${d.name} Domain →</a>
                    <a class="pill" href="index.html">← Back to Hub</a>
                </div>
            </div>
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["paper:" + p.id + ":cite"].caption}</div>
    </section>`;
};

const COURSE_ACCENTS = ["#7ec8bd", "#8c96d8", "#c8b482"];
const COURSE_VISUALS = ["ellipses", "wave-surface", "ruled-saddle", "torus-rings", "lissajous", "phase-flow"];

const coursesPage = () => {
    const tracks = SITE.courses || [];
    return `
    <section class="snap-section hero" id="courses-hero" data-domain="courses" data-sim="courses-index:hero" style="--a:var(--rgb-courses)">
        <div class="snap-inner">
            <div class="crumbs" data-hero><a href="index.html">Home</a> / Coursework</div>
            <h1 data-hero>Academic Coursework &amp;<br>Curricula</h1>
            <p class="lead" data-hero>Core and honours academic coursework across Indian Institute of Technology Madras, Vidya Bharati Mahavidyalaya, and advanced specialisations in stochastic calculus, machine learning, and systems architecture.</p>
            <div class="hero-eq glass" data-hero>$$A = U\\Sigma V^\\top = \\sum_{i=1}^r \\sigma_i\\,\\mathbf u_i\\,\\mathbf v_i^\\top,\\qquad i\\hbar\\,\\frac{\\partial\\psi}{\\partial t}=\\Big[-\\frac{\\hbar^2}{2m}\\nabla^2+V(\\mathbf r)\\Big]\\psi$$</div>
            <div class="snap-jump-pills" data-hero>
                <span class="snap-jump-label">Academic tracks:</span>
                ${tracks.map((tr) => `<a href="#track-${tr.track}" class="pill jump-pill" style="--a:var(--rgb-courses)"><strong>${tr.short || tr.degree}</strong></a>`).join("")}
            </div>
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["courses-index:hero"].caption}</div>
        <a class="snap-cue" href="#track-${tracks[0].track}">Scroll to curricula</a>
    </section>

    ${tracks.map((tr, i) => {
        const nextTarget = tracks[i + 1] ? `#track-${tracks[i + 1].track}` : "#courses-contact";
        const nextLabel = tracks[i + 1] ? `Next: ${tracks[i + 1].degree}` : "Next: Academic Contact";
        const d = SITE.domains[tr.domain];
        return `
    <section class="snap-section project-snap course-snap" id="track-${tr.track}" data-domain="courses" data-sim="track:${tr.track}" style="--a:var(--rgb-courses)">
        <div class="snap-inner course-inner">
            <h2 class="snap-title" data-reveal style="font-size:clamp(24px, 3.2vw, 42px)">${tr.degree}</h2>
            <p class="lead snap-lead" data-reveal>${tr.blurb}</p>
            <div class="course-grid" data-reveal>
                ${tr.items.map((item, idx) => {
                    const accent = COURSE_ACCENTS[(i * 3 + idx) % COURSE_ACCENTS.length];
                    const visual = COURSE_VISUALS[(i * 3 + idx) % COURSE_VISUALS.length];
                    return `
                <article class="course-card" data-course-visual="${visual}" style="--course-accent:${accent}">
                    <div class="course-card-top">
                        <span class="course-thread">${item.code} / ${String(idx + 1).padStart(2, "0")}</span>
                        <span class="course-track-meta"><i class="course-dot" aria-hidden="true"></i>${item.status}</span>
                    </div>
                    <span class="course-corner-plus" aria-hidden="true">+</span>
                    <div class="course-visual-wrap">
                        <canvas class="course-visual-canvas" data-visual="${visual}" data-accent="${accent}" aria-hidden="true"></canvas>
                    </div>
                    <div class="course-math-tag">$$${item.eq}$$</div>
                    <h3 class="course-title">${item.title}</h3>
                    <p class="course-desc">${item.desc}</p>
                    <div class="course-brief" hidden>
                        <div class="course-topics">${item.topics.map(t => `<span>${t}</span>`).join("")}</div>
                        ${item.relatedProject ? `<a href="project.html?p=${item.relatedProject}" class="course-proj-link">Inspect Project Application →</a>` : ""}
                    </div>
                    <div class="course-card-foot">
                        <button type="button" class="course-brief-toggle" aria-expanded="false">
                            <span class="course-foot-label">Open course brief</span>
                            <span class="course-foot-plus" aria-hidden="true">+</span>
                        </button>
                    </div>
                </article>`;
                }).join("")}
            </div>
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["track:" + tr.track].caption}</div>
        <a class="snap-cue" href="${nextTarget}">${nextLabel}</a>
    </section>`;
    }).join("")}

    <section class="snap-section about-contact-section" id="courses-contact" data-domain="contact" data-sim="courses-index:contact" style="--a:var(--rgb-contact)">
        <div class="snap-inner">
            <div class="section-head" data-reveal><span class="idx">${String(tracks.length + 1).padStart(2, "0")}</span><h2>Academic Transcripts &amp; Verification</h2></div>
            <p class="lead" data-reveal style="margin-bottom:28px">Official academic transcripts, syllabi, and coursework credentials available upon request for institutional and professional review.</p>
            <div class="pills" data-reveal style="margin-bottom:36px">
                <a class="pill" href="papers.html">Explore Research Papers →</a>
                <a class="pill" href="index.html">← Back to Portfolio Hub</a>
            </div>
            ${contactSection()}
        </div>
        <div class="sim-tag" aria-hidden="true">${SLIDE_SIMS["courses-index:contact"].caption}</div>
    </section>`;
};

const renderNav = (active, pageType) => {
    const isPaper = pageType === "paper";
    const isPapers = pageType === "papers" || isPaper;
    const isCourses = pageType === "courses";
    const badge = isPapers
        ? `<span class="nav-domain-pill" style="--a:var(--rgb-papers)"><span class="nav-pill-dot"></span>Research Papers</span>`
        : isCourses
        ? `<span class="nav-domain-pill" style="--a:var(--rgb-courses)"><span class="nav-pill-dot"></span>Coursework</span>`
        : "";
    const backLink = isPaper
        ? `<a href="papers.html" class="nav-back-link"><span class="full">← All Papers</span><span class="short">←</span></a>`
        : (isPapers || isCourses)
        ? `<a href="index.html" class="nav-back-link"><span class="full">← Hub</span><span class="short">←</span></a>`
        : "";
    return `
    <header class="nav glass">
        <div class="nav-brand-group">
            <a class="brand" href="index.html" aria-label="Home">KW<b>/</b><span>portfolio</span></a>
            ${badge}
        </div>
        <div class="nav-live" aria-hidden="true"><canvas></canvas></div>
        <nav class="links" aria-label="Navigation">
            ${backLink}
            <a href="papers.html" class="${isPapers ? 'active' : ''}"><span class="full">Papers</span><span class="short">Papers</span></a>
            <a href="courses.html" class="${isCourses ? 'active' : ''}"><span class="full">Courses</span><span class="short">Courses</span></a>
            <a href="${pageType === 'hub' ? '#about-contact' : 'index.html#about-contact'}" class="nav-contact-link"><span class="full">Contact</span><span class="short">Contact</span></a>
            <button class="sound-btn" type="button" aria-label="Mute sound effects" title="Mute audio"><svg class="sound-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path class="sound-waves" d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path class="sound-mute-slash" d="M22 9l-6 6M16 9l6 6"/></svg></button>
        </nav>
    </header>`;
};

const BASE_URL = "https://kushanwaghmare.github.io";
const STYLE_VER = 82;
const escAttr = (s) => String(s).replace(/"/g, "&quot;");
const PERSON_LD = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Person",
    "name": "Kushan Waghmare",
    "url": BASE_URL,
    "email": "mailto:kushanwaghmare@gmail.com",
    "sameAs": [
        "https://github.com/KushanWaghmare",
        "https://orcid.org/0009-0002-1842-8921"
    ],
    "affiliation": [
        { "@type": "CollegeOrUniversity", "name": "Indian Institute of Technology Madras" },
        { "@type": "CollegeOrUniversity", "name": "Vidya Bharati Mahavidyalaya" }
    ]
});

const buildHTML = ({ filename, domain, pageType, title, desc, mainContent }) => {
    const pageUrl = filename === "index.html" ? `${BASE_URL}/` : `${BASE_URL}/${filename}`;
    const safeTitle = escAttr(title);
    const safeDesc = escAttr(desc);
    return `<!doctype html>
<html lang="en-GB" data-domain="${domain}" data-page="${pageType}" data-theme="dark" data-font="space">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${title}</title>
    <meta name="description" content="${safeDesc}" />
    <meta name="author" content="Kushan Waghmare" />
    <meta name="theme-color" content="#000000" />
    <link rel="canonical" href="${pageUrl}" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDesc}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${pageUrl}" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:description" content="${safeDesc}" />
    <script type="application/ld+json">${PERSON_LD}</script>
    <link rel="icon" type="image/svg+xml" href="favicon.svg" />
    <script>try{document.documentElement.dataset.theme="dark";localStorage.setItem("theme","dark");const q=new URLSearchParams(location.search);const f=q.get("font")||localStorage.getItem("kw_font")||"space";document.documentElement.dataset.font=f;if(q.get("font"))localStorage.setItem("kw_font",f);const ly=q.get("layout")||localStorage.getItem("kw-layout");document.documentElement.dataset.layout=(ly!=="classic"&&window.innerWidth>=1100)?"callout":"classic";}catch(e){document.documentElement.dataset.theme="dark";document.documentElement.dataset.font="space";document.documentElement.dataset.layout=window.innerWidth>=1100?"callout":"classic";}</script>
    <link rel="preconnect" href="https://api.fontshare.com" crossorigin />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;700&family=Newsreader:ital,opsz,wght@0,6..72,300;0,6..72,400;0,6..72,500;1,6..72,400&family=Space+Grotesk:wght@600;700&display=swap" />
    <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&f[]=cabinet-grotesk@700,800&display=swap" />
    <link rel="stylesheet" href="shared/style.css?v=${STYLE_VER}" />
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" />
    <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>
    <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js"></script>
    <script defer src="shared/data.js?v=${STYLE_VER}"></script>
    <!-- Simulations: Mathematical Foundations -->
    <script defer src="shared/simulations/math/diffusion-math.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/math/mobius-math.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/math/lattice-math.js?v=${STYLE_VER}"></script>
    <!-- Simulations: Quantum & Black Hole Physics -->
    <script defer src="shared/simulations/quantum/qsim-math.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/blackhole/blackhole-physics.js?v=${STYLE_VER}"></script>
    <!-- Simulations: Slide Registry -->
    <script defer src="shared/simulations/canvas2d/slides.js?v=${STYLE_VER}"></script>
    <!-- Simulations: Unified Particle Engine (Core Stage) -->
    <script defer src="shared/simulations/core/thread-math.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/core/gpu-thread-shaders.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/core/gpu-thread-formations.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/laniakea/LaniakeaFormation.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/math/MathFormations.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/physics/PhysicsFormations.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/datascience/DataScienceFormation.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/quant/QuantCrystalFormation.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/cs/QuantumCSFormation.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/contact/EarthMoonContactFormation.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/core/gpu-thread.js?v=${STYLE_VER}"></script>
    <!-- Hyperspace & Spacecraft Overlay Engine -->
    <script defer src="https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.min.js"></script>
    <script defer src="https://cdn.jsdelivr.net/npm/three@0.147.0/examples/js/loaders/GLTFLoader.js"></script>
    <script defer src="https://cdn.jsdelivr.net/npm/three@0.147.0/examples/js/loaders/DRACOLoader.js"></script>${pageType === "hub" ? `
    <!-- Modular Section 3D Stages -->
    <script defer src="shared/simulations/stages/StageManager.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/stages/RiemannZetaStage.js?v=${STYLE_VER}"></script>` : ""}
    <script defer src="shared/simulations/hyperspace/HyperspaceEngine.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/hyperspace/SpacecraftController.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/hyperspace/HyperspaceAudio.js?v=${STYLE_VER}"></script>
    <script defer src="shared/simulations/hyperspace/HyperspaceJourneyController.js?v=${STYLE_VER}"></script>
    <!-- App Controller -->
    <script defer src="shared/app.js?v=${STYLE_VER}"></script>

</head>
<body>
    <canvas id="stage-canvas" class="stage-canvas" aria-hidden="true"></canvas>
    ${renderNav(domain, pageType)}
    <main id="main">${mainContent}</main>
</body>
</html>
`;
};

const generatedPages = [];
const writePage = (opts) => {
    fs.writeFileSync(path.join(root, opts.filename), buildHTML(opts));
    generatedPages.push(opts.filename);
    console.log(`Wrote ${opts.filename}`);
};

// 1. Hub
writePage({
    filename: "index.html",
    domain: "hub",
    pageType: "hub",
    title: "Kushan Waghmare · Portfolio",
    desc: "Kushan Waghmare: Data Science and Quantitative Finance student at IIT Madras. Mathematics, physics, data science, quant finance and computer science projects.",
    mainContent: hubPage()
});

// 2. Domains
for (const k of keys) {
    const d = SITE.domains[k];
    writePage({
        filename: d.file,
        domain: k,
        pageType: "domain",
        title: `${d.name} · Kushan Waghmare`,
        desc: d.blurb,
        mainContent: domainPage(k)
    });
}

// 3. Project detail shell
writePage({
    filename: "project.html",
    domain: "hub",
    pageType: "project",
    title: "Project · Kushan Waghmare",
    desc: "Project deep-dive: architecture and mathematics.",
    mainContent: projectIndexPage()
});

// 4. Papers page (Overview list)
writePage({
    filename: "papers.html",
    domain: "papers",
    pageType: "papers",
    title: "Research Papers · Kushan Waghmare",
    desc: "Preprints and research papers on non-equilibrium Langevin dynamics, high-frequency statistical arbitrage, and symplectic numerical integrators.",
    mainContent: papersPage()
});

// 4b. Paper detail shell (pre-rendered with the first paper for instant paint)
writePage({
    filename: "paper.html",
    domain: "papers",
    pageType: "paper",
    title: "Research Paper · Kushan Waghmare",
    desc: "Research paper deep-dive: abstract, mathematical formulation and analytical highlights.",
    mainContent: paperDetailPage(SITE.papers[0])
});

// 5. Courses page
writePage({
    filename: "courses.html",
    domain: "courses",
    pageType: "courses",
    title: "Academic Coursework & Curricula · Kushan Waghmare",
    desc: "Academic coursework and curricula at IIT Madras, Vidya Bharati Mahavidyalaya, and advanced specialisations in quantitative finance and computer systems.",
    mainContent: coursesPage()
});

// 6. 404 page (excluded from sitemap, uses shared STYLE_VER)
const build404HTML = () => `<!doctype html>
<html lang="en-GB" data-domain="hub" data-page="404" data-theme="dark" data-font="space">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>404 · Page Not Found · Kushan Waghmare</title>
    <meta name="robots" content="noindex" />
    <meta name="theme-color" content="#000000" />
    <link rel="icon" type="image/svg+xml" href="favicon.svg" />
    <link rel="preconnect" href="https://api.fontshare.com" crossorigin />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;700&family=Newsreader:ital,opsz,wght@0,6..72,300;0,6..72,400;0,6..72,500;1,6..72,400&family=Space+Grotesk:wght@600;700&display=swap" />
    <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&f[]=cabinet-grotesk@700,800&display=swap" />
    <link rel="stylesheet" href="shared/style.css?v=${STYLE_VER}" />
</head>
<body>
    <header class="nav glass">
        <div class="nav-brand-group">
            <a class="brand" href="index.html" aria-label="Home">KW<b>/</b><span>portfolio</span></a>
        </div>
        <nav class="links" aria-label="Navigation">
            <a href="index.html"><span class="full">← Hub</span><span class="short">←</span></a>
            <a href="papers.html"><span class="full">Papers</span><span class="short">Papers</span></a>
            <a href="courses.html"><span class="full">Courses</span><span class="short">Courses</span></a>
        </nav>
    </header>
    <main id="main">
        <section class="snap-section hero" style="--a:var(--rgb-hub);background:radial-gradient(ellipse 70% 55% at 50% 45%, rgba(var(--rgb-hub),0.14), transparent 70%)">
            <div class="snap-inner">
                <div class="crumbs" data-hero><a href="index.html">Home</a> / <span>404</span></div>
                <h1 data-hero>404 · Beyond the Horizon</h1>
                <p class="lead snap-lead" data-hero>The coordinates you requested do not exist in this manifold. Return to the portfolio hub to explore mathematics, physics, data science, quant finance and computer science.</p>
                <div class="snap-actions" data-hero>
                    <a href="index.html" class="snap-cta-btn glass" style="--a:var(--rgb-hub)">
                        <span>Return to Portfolio Hub</span>
                        <span class="arr">→</span>
                    </a>
                </div>
            </div>
        </section>
    </main>
</body>
</html>
`;
fs.writeFileSync(path.join(root, "404.html"), build404HTML());
console.log("Wrote 404.html");

// 7. Sitemap
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${generatedPages.map((f) => `  <url><loc>${f === "index.html" ? `${BASE_URL}/` : `${BASE_URL}/${f}`}</loc></url>`).join("\n")}
</urlset>
`;
fs.writeFileSync(path.join(root, "sitemap.xml"), sitemapXml);
console.log(`Wrote sitemap.xml (${generatedPages.length} URLs)`);

