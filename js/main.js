/* Shared behaviour for every page.
   1. Motion: unless the visitor asks for reduced motion, .motion goes on the
      root, which turns on the hero's starting state in style.css. Nothing is
      hidden without it, so the page works without this script.
   2. Header: frosted once the page scrolls (.is-scrolled); on the homepage
      the small name appears once the big one has scrolled out of view, so the
      two never show together.
   3. The homepage hero fades in once, as the page opens.
   4. Copy buttons: a <button data-copy="text" hidden> next to the email
      address is shown only where the Clipboard API works. Its label says
      "Copied" (or "Failed") for a moment, and the role="status" element
      beside it announces the result in full. */
(() => {
    'use strict';

    const root = document.documentElement;

    // Pages also set this in <head> to avoid a flash; repeated here as a fallback.
    root.classList.add('js');

    const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (motion) root.classList.add('motion');

    // ---------- Header ----------

    const header = document.querySelector('.site-header');
    if (header) {
        let queued = false;
        const update = () => {
            queued = false;
            header.classList.toggle('is-scrolled', window.scrollY > 8);
        };
        window.addEventListener('scroll', () => {
            if (queued) return;
            queued = true;
            requestAnimationFrame(update);
        }, { passive: true });
        update();
    }

    const heroName = document.getElementById('hero-name');
    if (header && header.hasAttribute('data-home')) {
        if (heroName && 'IntersectionObserver' in window) {
            new IntersectionObserver(([entry]) => {
                header.classList.toggle('is-past-hero', !entry.isIntersecting);
            }, { rootMargin: '-64px 0px 0px 0px' }).observe(heroName);
        } else {
            header.classList.add('is-past-hero');
        }
    }

    // ---------- The homepage hero ----------

    // Two frames, so the starting state is drawn before it changes.
    const hero = document.querySelector('.hero');
    if (motion && hero) {
        requestAnimationFrame(() => requestAnimationFrame(() => hero.classList.add('is-in')));
    }

    // ---------- Copy buttons ----------

    // The Clipboard API needs a secure context (https or localhost); without
    // it the buttons stay hidden rather than offering something that fails.
    if (!navigator.clipboard || !window.isSecureContext) return;

    document.querySelectorAll('[data-copy]').forEach((button) => {
        const status = button.parentElement.querySelector('[role="status"]');
        // Only the first text node changes, so a visually hidden suffix
        // (" email address") stays part of the button's accessible name.
        const label = button.firstChild;
        const original = label.textContent;
        let timer = 0;

        function report(shown, announced) {
            label.textContent = shown;
            if (status) status.textContent = announced;
            clearTimeout(timer);
            timer = setTimeout(() => {
                label.textContent = original;
                if (status) status.textContent = '';
            }, 2500);
        }

        button.hidden = false;
        button.addEventListener('click', () => {
            navigator.clipboard.writeText(button.dataset.copy).then(
                () => report('Copied', 'Copied'),
                () => report('Failed', 'Couldn’t copy. Select the address and copy it instead.')
            );
        });
    });
})();
