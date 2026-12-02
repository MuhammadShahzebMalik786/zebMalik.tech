/* ==============================================================================
   zebMalik.tech Blog Engine & Supabase Client Integration
   ============================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ZebBlog = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Supabase Project Credentials
  var SUPABASE_URL = window.ZEBMALIK_SUPABASE_URL || 'https://qfsmwivvcfpkutqszlhd.supabase.co';
  var SUPABASE_ANON_KEY = window.ZEBMALIK_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFmc213aXZ2Y2Zwa3V0cXN6bGhkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAyNjI5NTUsImV4cCI6MjEwNTgzODk1NX0.rWln2NStaO3DNTNZzrJOk_F7FkG4hqijwPvm1aP199M';

  var client = null;

  function getClient() {
    if (!client) {
      if (!window.supabase) {
        console.error('Supabase client library not loaded. Make sure to include @supabase/supabase-js CDN.');
        return null;
      }
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    }
    return client;
  }

  // --- Auth Utilities ---
  async function getCurrentUser() {
    var sb = getClient();
    if (!sb) return null;
    var res = await sb.auth.getUser();
    return res.data ? res.data.user : null;
  }

  async function getAuthorProfile(userId) {
    var sb = getClient();
    if (!sb || !userId) return null;
    var res = await sb.from('profiles').select('*').eq('id', userId).single();
    return res.data;
  }

  async function fetchPublicAuthor(identifier) {
    var sb = getClient();
    if (!sb || !identifier) return null;
    identifier = identifier.trim();

    // 1. Try finding by username
    var res = await sb
      .from('profiles')
      .select('id, full_name, username, bio, avatar_url, created_at')
      .eq('username', identifier)
      .maybeSingle();

    if (res && res.data) return res.data;

    // 2. If not found and identifier looks like a UUID, try finding by id
    var uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (uuidPattern.test(identifier)) {
      var idRes = await sb
        .from('profiles')
        .select('id, full_name, username, bio, avatar_url, created_at')
        .eq('id', identifier)
        .maybeSingle();
      if (idRes && idRes.data) return idRes.data;
    }

    return null;
  }

  async function fetchAuthorPublishedPosts(authorId) {
    var sb = getClient();
    if (!sb || !authorId) return [];
    var res = await sb
      .from('posts')
      .select('id, title, slug, excerpt, cover_image_url, tags, view_count, published_at, profiles(full_name, username, avatar_url)')
      .eq('author_id', authorId)
      .eq('status', 'published')
      .order('published_at', { ascending: false });

    return (res.data || []).map(normalizePost);
  }

  async function updateAuthorProfile(profileData) {
    var sb = getClient();
    var user = await getCurrentUser();
    if (!sb || !user) throw new Error('Must be logged in to update profile.');

    var payload = {};
    if (profileData.full_name !== undefined) payload.full_name = profileData.full_name.trim();
    if (profileData.username !== undefined) {
      payload.username = profileData.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    }
    if (profileData.bio !== undefined) payload.bio = profileData.bio.trim();
    if (profileData.avatar_url !== undefined) payload.avatar_url = profileData.avatar_url.trim();
    if (profileData.payout_method !== undefined) payload.payout_method = profileData.payout_method;
    if (profileData.payout_details !== undefined) payload.payout_details = profileData.payout_details.trim();
    if (profileData.website !== undefined) payload.website = profileData.website.trim();
    if (profileData.github_url !== undefined) payload.github_url = profileData.github_url.trim();
    if (profileData.twitter_url !== undefined) payload.twitter_url = profileData.twitter_url.trim();
    if (profileData.linkedin_url !== undefined) payload.linkedin_url = profileData.linkedin_url.trim();

    var res = await sb.from('profiles').update(payload).eq('id', user.id).select().single();
    if (res.error && res.error.code === '42703') {
      delete payload.website;
      delete payload.github_url;
      delete payload.twitter_url;
      delete payload.linkedin_url;
      res = await sb.from('profiles').update(payload).eq('id', user.id).select().single();
    }
    return res;
  }

  async function signInWithPassword(email, password) {
    var sb = getClient();
    if (!sb) return { error: { message: 'Database client not ready' } };
    return await sb.auth.signInWithPassword({ email: email, password: password });
  }

  // Blacklist of disposable and temporary email domains
  var DISPOSABLE_DOMAINS = [
    'mailinator.com', 'tempmail.com', 'temp-mail.org', '10minutemail.com',
    'guerrillamail.com', 'throwawaymail.com', 'yopmail.com', 'dispostable.com',
    'sharklasers.com', 'trashmail.com', 'getairmail.com', 'fakeinbox.com',
    'maildrop.cc', 'inboxkitten.com', 'crazymailing.com', 'mohmal.com',
    'generator.email', 'emailondeck.com', 'mytemp.email', 'tempail.com',
    'burnermail.io', 'nada.ltd', 'getnada.com', 'fakemailgenerator.com',
    'tempmail.net', 'disposablemail.com', 'temp-mail.io', 'dropmail.me',
    'tempmailo.com', 'trashmail.net', 'throwawaymail.org', 'mytempemail.com'
  ];

  function isDisposableEmail(email) {
    if (!email || !email.includes('@')) return false;
    var domain = email.split('@')[1].toLowerCase().trim();
    return DISPOSABLE_DOMAINS.indexOf(domain) !== -1;
  }

  async function signUpWithPassword(email, password, fullName) {
    var sb = getClient();
    if (!sb) return { error: { message: 'Database client not ready' } };

    var cleanName = (fullName || '').trim();
    if (cleanName.length < 3) {
      return { error: { message: 'Full legal name is required (minimum 3 letters) to ensure payout eligibility.' } };
    }

    var cleanEmail = (email || '').toLowerCase().trim();
    if (isDisposableEmail(cleanEmail)) {
      return { error: { message: 'Temporary / disposable emails are not permitted. Please register with a permanent personal or business email.' } };
    }

    if (!password || password.length < 8 || !/\d/.test(password)) {
      return { error: { message: 'Password must be at least 8 characters long and contain at least one number.' } };
    }

    return await sb.auth.signUp({
      email: cleanEmail,
      password: password,
      options: { data: { full_name: cleanName } }
    });
  }

  async function signInWithEmail(email) {
    var sb = getClient();
    if (!sb) return { error: 'Client not loaded' };
    return await sb.auth.signInWithOtp({
      email: email,
      options: { emailRedirectTo: window.location.origin + '/author-dashboard' }
    });
  }

  async function signInWithGoogle() {
    var sb = getClient();
    if (!sb) return { error: 'Client not loaded' };
    return await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + '/author-dashboard' }
    });
  }

  async function signOut() {
    var sb = getClient();
    if (!sb) return;
    await sb.auth.signOut();
    window.location.reload();
  }

  async function resetPasswordForEmail(email) {
    var sb = getClient();
    if (!sb) return { error: { message: 'Database client not ready' } };
    return await sb.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + '/write'
    });
  }

  async function updateUserPassword(newPassword) {
    var sb = getClient();
    if (!sb) return { error: { message: 'Database client not ready' } };
    return await sb.auth.updateUser({ password: newPassword });
  }

  // --- Category Taxonomy & Hierarchical Organization ---
  var CATEGORIES = [
    { id: 'all', label: 'All Articles', icon: '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>' },
    { id: 'data-engineering', label: 'Data Engineering & Pipelines', icon: '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>' },
    { id: 'ai-agents', label: 'AI Systems & Agents', icon: '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/></svg>' },
    { id: 'backend-db', label: 'Backend & Databases', icon: '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>' },
    { id: 'devops-systems', label: 'DevOps & Systems', icon: '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>' },
    { id: 'research', label: 'Open Research & Insights', icon: '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' }
  ];

  function inferCategory(post) {
    if (!post) return CATEGORIES[1];
    var explicit = (post.category || '').toString().trim().toLowerCase();
    for (var i = 0; i < CATEGORIES.length; i++) {
      var cat = CATEGORIES[i];
      if (cat.id !== 'all' && (explicit === cat.id.toLowerCase() || explicit === cat.label.toLowerCase() || explicit.indexOf(cat.id) !== -1)) {
        return cat;
      }
    }

    var tags = (post.tags || []).map(function (t) { return (t || '').toLowerCase(); });
    var title = (post.title || '').toLowerCase();
    var combined = title + ' ' + tags.join(' ');

    // 1. Open Research & Insights (early check for meta / studio / community)
    if (/what is zebmalik\.tech|tech journalism|write for us|open research|insights|community|interview/i.test(combined)) {
      return CATEGORIES[5];
    }
    // 2. Data Engineering & Pipelines
    if (/duckdb|scraping|scraper|crawl|crawler|etl|pipeline|pipelines|extraction|playwright|puppeteer|selenium|dataops|parquet/i.test(combined)) {
      return CATEGORIES[1];
    }
    // 3. AI Systems & Agents
    if (/rag|llm|ollama|pydantic|langchain|vector|agent|agents|smartphones|ai phone|ai |chatbot|gpt|openai|gemini/i.test(combined)) {
      return CATEGORIES[2];
    }
    // 4. Backend & Databases
    if (/postgresql|postgres|fastapi|websockets|redis|sql|database|rest api|connection pooling|backend|supabase/i.test(combined)) {
      return CATEGORIES[3];
    }
    // 5. DevOps & Systems
    if (/mmap|memory|linux|jwt|security|rls|auth|wasm|webassembly|cloudflare|nextjs|edge|devops|c\+\+|operating system/i.test(combined)) {
      return CATEGORIES[4];
    }

    return CATEGORIES[5];
  }

  function calculateReadTime(text) {
    if (!text) return 5;
    var cleanText = text.replace(/<[^>]*>/g, ' ').replace(/[#*`_~\[\]]/g, ' ');
    var words = cleanText.trim().split(/\s+/).filter(Boolean).length;
    var minutes = Math.ceil(words / 200);
    return Math.max(minutes, 3);
  }

  // --- Bookmarks & Read Later (localStorage with memory fallback) ---
  var BOOKMARKS_KEY = 'zebmalik_blog_bookmarks';
  var _memBookmarks = [];

  function getBookmarks() {
    try {
      var data = localStorage.getItem(BOOKMARKS_KEY);
      return data ? JSON.parse(data) : _memBookmarks;
    } catch (_) {
      return _memBookmarks;
    }
  }

  function isBookmarked(slug) {
    if (!slug) return false;
    var list = getBookmarks();
    return list.indexOf(slug) !== -1;
  }

  function toggleBookmark(slug) {
    if (!slug) return false;
    var list = getBookmarks();
    var idx = list.indexOf(slug);
    var added = false;
    if (idx !== -1) {
      list.splice(idx, 1);
      added = false;
    } else {
      list.unshift(slug);
      added = true;
    }
    _memBookmarks = list;
    try {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(list));
    } catch (_) {}
    return added;
  }

  // --- Related Articles Recommender ---
  function getRelatedPosts(currentPost, allPosts, limit) {
    limit = limit || 3;
    if (!currentPost || !allPosts || !allPosts.length) return [];
    var curTags = (currentPost.tags || []).map(function(t) { return (t || '').toLowerCase(); });
    var curCat = currentPost.category_id;
    var curSlug = currentPost.slug;

    var scored = allPosts
      .filter(function(p) { return p.slug !== curSlug; })
      .map(function(p) {
        var score = 0;
        if (p.category_id === curCat) score += 4;
        var pTags = (p.tags || []).map(function(t) { return (t || '').toLowerCase(); });
        pTags.forEach(function(t) {
          if (curTags.indexOf(t) !== -1) score += 2;
        });
        return { post: p, score: score };
      });

    scored.sort(function(a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return (b.post.view_count || 0) - (a.post.view_count || 0);
    });

    return scored.slice(0, limit).map(function(item) { return item.post; });
  }

  function filterPosts(posts, criteria) {
    if (!posts || !Array.isArray(posts)) return [];
    criteria = criteria || {};
    var query = (criteria.query || '').trim().toLowerCase();
    var catId = criteria.categoryId || 'all';
    var tag = (criteria.tag || '').trim().toLowerCase();
    var onlyBookmarks = Boolean(criteria.onlyBookmarks);

    var bookmarkedSlugs = onlyBookmarks ? getBookmarks() : [];

    return posts.filter(function (post) {
      // 0. Bookmarks check
      if (onlyBookmarks) {
        if (bookmarkedSlugs.indexOf(post.slug) === -1) {
          return false;
        }
      }

      // 1. Category check
      if (catId && catId !== 'all') {
        if (post.category_id !== catId) {
          return false;
        }
      }

      // 2. Tag check
      if (tag) {
        var postTags = (post.tags || []).map(function (t) { return (t || '').toLowerCase(); });
        if (!postTags.includes(tag)) {
          return false;
        }
      }

      // 3. Query search (across title, excerpt, tags, author name, category)
      if (query) {
        var titleMatch = (post.title || '').toLowerCase().indexOf(query) !== -1;
        var excerptMatch = (post.excerpt || '').toLowerCase().indexOf(query) !== -1;
        var authorName = (post.profiles && post.profiles.full_name) ? post.profiles.full_name.toLowerCase() : '';
        var authorMatch = authorName.indexOf(query) !== -1;
        var catMatch = (post.category_label || '').toLowerCase().indexOf(query) !== -1;
        var tagMatch = (post.tags || []).some(function (t) {
          return (t || '').toLowerCase().indexOf(query) !== -1;
        });

        if (!titleMatch && !excerptMatch && !authorMatch && !catMatch && !tagMatch) {
          return false;
        }
      }

      return true;
    });
  }

  function normalizePost(post) {
    if (!post) return post;
    if (post.slug === 'building-production-rag-systems-python') {
      if (!post.cover_image_url || post.cover_image_url.includes('1677442136019-21780efad99a')) {
        post.cover_image_url = 'https://zebmalik.tech/rag-systems-architecture.webp';
      }
    }
    var cat = inferCategory(post);
    post.category_id = cat.id;
    post.category_label = cat.label;
    post.category_icon = cat.icon;
    post.read_minutes = calculateReadTime(post.content_markdown || post.excerpt || '');
    return post;
  }

  // --- Posts & Feed Utilities ---
  async function fetchPublishedPosts(limit, tag) {
    var sb = getClient();
    if (!sb) return [];
    var query = sb
      .from('posts')
      .select('id, title, slug, excerpt, cover_image_url, tags, view_count, published_at, profiles(full_name, username, avatar_url)')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(limit || 100);

    if (tag) {
      query = query.contains('tags', [tag]);
    }

    var res = await query;
    return (res.data || []).map(normalizePost);
  }

  async function fetchPostBySlug(slug) {
    var sb = getClient();
    if (!sb || !slug) return null;

    // 1. Try public published query (fast path for readers)
    var res = await sb
      .from('posts')
      .select('*, profiles(full_name, username, bio, avatar_url)')
      .eq('slug', slug)
      .eq('status', 'published')
      .maybeSingle();

    if (res && res.data) return normalizePost(res.data);

    // 2. If not published, check if user is logged in (author or admin preview)
    try {
      var user = await getCurrentUser();
      if (user) {
        var previewRes = await sb
          .from('posts')
          .select('*, profiles(full_name, username, bio, avatar_url)')
          .eq('slug', slug)
          .maybeSingle();
        if (previewRes && previewRes.data) return normalizePost(previewRes.data);
      }
    } catch (e) {
      console.warn('Preview fetch error:', e);
    }

    return null;
  }

  async function fetchPostById(id) {
    var sb = getClient();
    if (!sb || !id) return null;
    var res = await sb
      .from('posts')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    return normalizePost(res.data) || null;
  }

  // --- View Tracking with Anti-Bot & Retention Verification ---
  async function trackVerifiedView(postId) {
    var sb = getClient();
    if (!sb || !postId) return;

    // 1. Anti-Bot Shields: Verify real human browser
    if (navigator.webdriver) {
      console.warn('[ZebBlog] Automated browser detected (webdriver=true). View rejected.');
      return;
    }
    var botPatterns = /bot|spider|crawl|slurp|headless|phantom|selenium|puppeteer|playwright|curl|wget|python-requests|archive\.org/i;
    if (botPatterns.test(navigator.userAgent || '')) {
      console.warn('[ZebBlog] Automated bot/crawler detected. View rejected.');
      return;
    }
    if (!window.screen || window.screen.width === 0 || window.screen.height === 0) {
      console.warn('[ZebBlog] Zero-dimension display detected. View rejected.');
      return;
    }

    // 2. Wait 8 seconds on the page before counting a legitimate read
    setTimeout(async function () {
      try {
        var rawId = navigator.userAgent + '|' + (screen.width + 'x' + screen.height) + '|' + (new Date().getTimezoneOffset());
        var buffer = new TextEncoder().encode(rawId);
        var hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
        var hashArray = Array.from(new Uint8Array(hashBuffer));
        var ipHash = hashArray.map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');

        var res = await sb.rpc('record_verified_view', {
          target_post_id: postId,
          client_ip_hash: ipHash
        });
        if (res && res.error) {
          console.warn('[ZebBlog] Verified view note:', res.error.message || res.error);
        } else if (res && res.data === true) {
          console.log('[ZebBlog] ✓ Verified read recorded and author balance credited.');
        } else {
          console.log('[ZebBlog] Read noted (daily IP limit reached for this article).');
        }
      } catch (e) {
        console.warn('[ZebBlog] View tracking note:', e);
      }
    }, 8000);
  }

  // --- Author Publishing & Dashboard Utilities ---
  async function savePostDraft(postData) {
    var sb = getClient();
    var user = await getCurrentUser();
    if (!sb || !user) throw new Error('Must be logged in to save drafts.');

    var payload = {
      author_id: user.id,
      title: postData.title,
      slug: postData.slug,
      excerpt: postData.excerpt,
      content_markdown: postData.content_markdown,
      cover_image_url: postData.cover_image_url || '',
      tags: postData.tags || [],
      status: postData.status || 'draft',
      updated_at: new Date().toISOString()
    };

    if (postData.category) {
      if (!payload.tags.includes(postData.category)) {
        payload.tags.unshift(postData.category);
      }
      payload.category = postData.category;
    }

    var result;
    if (postData.id) {
      result = await sb.from('posts').update(payload).eq('id', postData.id).select().single();
      if (result.error && result.error.code === '42703') {
        delete payload.category;
        result = await sb.from('posts').update(payload).eq('id', postData.id).select().single();
      }
    } else {
      result = await sb.from('posts').insert(payload).select().single();
      if (result.error && result.error.code === '42703') {
        delete payload.category;
        result = await sb.from('posts').insert(payload).select().single();
      }
    }
    return result;
  }

  async function fetchAuthorPosts(authorId) {
    var sb = getClient();
    if (!sb || !authorId) return [];
    var res = await sb
      .from('posts')
      .select('*')
      .eq('author_id', authorId)
      .order('created_at', { ascending: false });
    return res.data || [];
  }

  async function requestPayout(authorId, amount, details) {
    var sb = getClient();
    if (!sb || !authorId) throw new Error('Unauthorized');
    return await sb.from('payout_requests').insert({
      author_id: authorId,
      amount: amount,
      notes: details
    });
  }

  // --- Admin Moderation & Operations ---
  async function fetchAdminPendingPosts() {
    var sb = getClient();
    if (!sb) return [];
    var res = await sb
      .from('posts')
      .select('*, profiles(full_name, username, avatar_url, email)')
      .eq('status', 'pending')
      .order('created_at', { ascending: false });
    return res.data || [];
  }

  async function fetchAdminAllPosts() {
    var sb = getClient();
    if (!sb) return [];
    var res = await sb
      .from('posts')
      .select('*, profiles(full_name, username, avatar_url, email)')
      .order('created_at', { ascending: false });
    return res.data || [];
  }

  async function fetchAdminAllAuthors() {
    var sb = getClient();
    if (!sb) return [];
    var res = await sb
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });
    return res.data || [];
  }

  async function adminApprovePost(postId) {
    var sb = getClient();
    if (!sb || !postId) throw new Error('Missing parameter');
    return await sb
      .from('posts')
      .update({ status: 'published', published_at: new Date().toISOString() })
      .eq('id', postId);
  }

  async function adminRejectPost(postId, reason) {
    var sb = getClient();
    if (!sb || !postId) throw new Error('Missing parameter');
    return await sb
      .from('posts')
      .update({ status: 'rejected', rejection_reason: reason || '' })
      .eq('id', postId);
  }

  async function adminUnpublishPost(postId) {
    var sb = getClient();
    if (!sb || !postId) throw new Error('Missing parameter');
    return await sb
      .from('posts')
      .update({ status: 'draft' })
      .eq('id', postId);
  }

  async function fetchAdminPayoutRequests() {
    var sb = getClient();
    if (!sb) return [];
    var res = await sb
      .from('payout_requests')
      .select('*, profiles(full_name, username, payout_method, payout_details)')
      .order('requested_at', { ascending: false });
    return res.data || [];
  }

  async function adminUpdatePayoutStatus(requestId, status) {
    var sb = getClient();
    if (!sb || !requestId) throw new Error('Missing parameter');
    return await sb
      .from('payout_requests')
      .update({ status: status, processed_at: new Date().toISOString() })
      .eq('id', requestId);
  }

  async function adminDeletePost(postId) {
    var sb = getClient();
    if (!sb || !postId) throw new Error('Missing parameter');
    return await sb
      .from('posts')
      .delete()
      .eq('id', postId);
  }

  async function adminToggleUserAdmin(userId, makeAdmin) {
    var sb = getClient();
    if (!sb || !userId) throw new Error('Missing parameter');
    return await sb
      .from('profiles')
      .update({ is_admin: makeAdmin })
      .eq('id', userId);
  }

  async function claimAdminRole(adminKey) {
    var sb = getClient();
    if (!sb) return { error: { message: 'Database client not ready' } };
    try {
      return await sb.rpc('claim_admin_role', { admin_key: adminKey });
    } catch (e) {
      return { error: e };
    }
  }

  // --- Client-side Image Optimization to WebP ---
  function convertToWebP(file, maxDimension, quality) {
    return new Promise(function (resolve, reject) {
      if (!file || !file.type.startsWith('image/')) {
        return reject(new Error('Selected file is not an image.'));
      }
      var maxDim = maxDimension || 1600;
      var qual = quality || 0.82;

      var reader = new FileReader();
      reader.onload = function (e) {
        var img = new Image();
        img.onload = function () {
          var width = img.width;
          var height = img.height;

          // Responsive downscaling to preserve storage & speed
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          var canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob(function (blob) {
            if (!blob) return reject(new Error('Canvas WebP conversion failed.'));
            resolve(blob);
          }, 'image/webp', qual);
        };
        img.onerror = function () { reject(new Error('Failed to load image.')); };
        img.src = e.target.result;
      };
      reader.onerror = function () { reject(new Error('Failed to read file.')); };
      reader.readAsDataURL(file);
    });
  }

  // --- Upload to Supabase Storage as WebP ---
  async function uploadBlogImage(file) {
    var sb = getClient();
    var user = await getCurrentUser();
    if (!sb || !user) throw new Error('You must be signed in to upload images.');

    // 1. Convert to high-efficiency WebP locally in browser
    var webpBlob = await convertToWebP(file, 1600, 0.82);

    // 2. Generate unique path
    var filename = Date.now() + '-' + Math.random().toString(36).substring(2, 8) + '.webp';
    var filePath = user.id + '/' + filename;

    // 3. Upload to 'blog-images' bucket
    var uploadRes = await sb.storage
      .from('blog-images')
      .upload(filePath, webpBlob, {
        contentType: 'image/webp',
        cacheControl: '31536000',
        upsert: false
      });

    if (uploadRes.error) throw uploadRes.error;

    // 4. Return public CDN URL
    var publicUrlRes = sb.storage.from('blog-images').getPublicUrl(filePath);
    return publicUrlRes.data.publicUrl;
  }

  // --- Zero-Trust HTML Sanitizer (Anti-XSS & Script Injection Shield) ---
  function sanitizeHtml(dirtyHtml) {
    if (!dirtyHtml || typeof dirtyHtml !== 'string') return '';
    try {
      var parser = new DOMParser();
      var doc = parser.parseFromString(dirtyHtml, 'text/html');

      // 1. Remove dangerous script and embedding tags
      var forbiddenTags = ['script', 'style', 'iframe', 'embed', 'object', 'applet', 'meta', 'link', 'form', 'input', 'textarea', 'button', 'noscript'];
      forbiddenTags.forEach(function (tag) {
        var els = doc.querySelectorAll(tag);
        els.forEach(function (el) { el.remove(); });
      });

      // 2. Strip dangerous event attributes and unsafe URL protocols
      var allEls = doc.querySelectorAll('*');
      allEls.forEach(function (el) {
        var attrs = Array.from(el.attributes);
        attrs.forEach(function (attr) {
          var name = attr.name.toLowerCase();
          var val = (attr.value || '').trim().toLowerCase();

          // Remove all inline event handlers (onclick, onerror, onload, etc.)
          if (name.startsWith('on')) {
            el.removeAttribute(attr.name);
          }

          // Block unsafe URI protocols in links and media sources
          if (name === 'href' || name === 'src' || name === 'action' || name === 'xlink:href') {
            if (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html')) {
              el.removeAttribute(attr.name);
            }
          }
        });
      });

      return doc.body.innerHTML;
    } catch (e) {
      console.warn('HTML Sanitization error:', e);
      return '';
    }
  }

  return {
    getClient: getClient,
    getCurrentUser: getCurrentUser,
    getAuthorProfile: getAuthorProfile,
    fetchAuthorProfile: getAuthorProfile,
    signInWithPassword: signInWithPassword,
    signUpWithPassword: signUpWithPassword,
    signInWithEmail: signInWithEmail,
    signInWithGoogle: signInWithGoogle,
    signOut: signOut,
    fetchPublishedPosts: fetchPublishedPosts,
    fetchPostBySlug: fetchPostBySlug,
    fetchPostById: fetchPostById,
    trackVerifiedView: trackVerifiedView,
    savePostDraft: savePostDraft,
    fetchAuthorPosts: fetchAuthorPosts,
    requestPayout: requestPayout,
    convertToWebP: convertToWebP,
    uploadBlogImage: uploadBlogImage,
    resetPasswordForEmail: resetPasswordForEmail,
    updateUserPassword: updateUserPassword,
    fetchAdminPendingPosts: fetchAdminPendingPosts,
    fetchAdminAllPosts: fetchAdminAllPosts,
    fetchAdminAllAuthors: fetchAdminAllAuthors,
    adminApprovePost: adminApprovePost,
    adminRejectPost: adminRejectPost,
    adminUnpublishPost: adminUnpublishPost,
    fetchAdminPayoutRequests: fetchAdminPayoutRequests,
    adminUpdatePayoutStatus: adminUpdatePayoutStatus,
    adminDeletePost: adminDeletePost,
    adminToggleUserAdmin: adminToggleUserAdmin,
    claimAdminRole: claimAdminRole,
    sanitizeHtml: sanitizeHtml,
    CATEGORIES: CATEGORIES,
    inferCategory: inferCategory,
    calculateReadTime: calculateReadTime,
    filterPosts: filterPosts,
    fetchPublicAuthor: fetchPublicAuthor,
    fetchAuthorPublishedPosts: fetchAuthorPublishedPosts,
    updateAuthorProfile: updateAuthorProfile,
    getBookmarks: getBookmarks,
    isBookmarked: isBookmarked,
    toggleBookmark: toggleBookmark,
    getRelatedPosts: getRelatedPosts
  };
}));
