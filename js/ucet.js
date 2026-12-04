// Účty zákazníků – přihlášení, registrace, historie půjčení.
// Když je vyplněný js/supabase-config.js, používá se Supabase. Jinak ukázkový režim v prohlížeči.
(function () {
  var configured = !!(window.SUPABASE_URL && window.SUPABASE_ANON_KEY);
  var sb = null;

  function loadSupabase() {
    if (!configured) return Promise.resolve(null);
    if (sb) return Promise.resolve(sb);
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
      s.onload = function () { sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY); resolve(sb); };
      s.onerror = function () { reject(new Error("Nepodařilo se načíst připojení k databázi.")); };
      document.head.appendChild(s);
    });
  }

  // ---------- Ukázkový režim (bez databáze) ----------
  var LS_USER = "helios_demo_user", LS_TRIPS = "helios_demo_trips";
  function demoTrips() { try { return JSON.parse(localStorage.getItem(LS_TRIPS)) || []; } catch (e) { return []; } }
  function demoSave(t) { localStorage.setItem(LS_TRIPS, JSON.stringify(t)); }

  var Auth = {
    configured: configured,

    getUser: function () {
      if (!configured) {
        var u = localStorage.getItem(LS_USER);
        return Promise.resolve(u ? JSON.parse(u) : null);
      }
      return loadSupabase().then(function (c) { return c.auth.getSession(); }).then(function (r) {
        var u = r.data.session && r.data.session.user;
        return u ? { id: u.id, email: u.email, jmeno: (u.user_metadata || {}).jmeno || "" } : null;
      });
    },

    signUp: function (jmeno, email, heslo, telefon) {
      if (!configured) {
        localStorage.setItem(LS_USER, JSON.stringify({ id: "demo", email: email, jmeno: jmeno }));
        return Promise.resolve({ needsConfirm: false });
      }
      return loadSupabase().then(function (c) {
        return c.auth.signUp({ email: email, password: heslo, options: { data: { jmeno: jmeno, telefon: telefon } } });
      }).then(function (r) {
        if (r.error) throw r.error;
        return { needsConfirm: !r.data.session };
      });
    },

    signIn: function (email, heslo) {
      if (!configured) {
        var u = localStorage.getItem(LS_USER);
        var user = u ? JSON.parse(u) : { id: "demo", email: email, jmeno: "" };
        user.email = email;
        localStorage.setItem(LS_USER, JSON.stringify(user));
        return Promise.resolve(user);
      }
      return loadSupabase().then(function (c) { return c.auth.signInWithPassword({ email: email, password: heslo }); })
        .then(function (r) { if (r.error) throw r.error; return r.data.user; });
    },

    resetPassword: function (email) {
      if (!configured) return Promise.resolve();
      return loadSupabase().then(function (c) {
        return c.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/ucet.html" });
      }).then(function (r) { if (r.error) throw r.error; });
    },

    signOut: function () {
      if (!configured) { localStorage.removeItem(LS_USER); return Promise.resolve(); }
      return loadSupabase().then(function (c) { return c.auth.signOut(); });
    },

    listTrips: function () {
      if (!configured) {
        return Promise.resolve(demoTrips().sort(function (a, b) { return a.datum_od < b.datum_od ? 1 : -1; }));
      }
      return loadSupabase().then(function (c) {
        return c.from("pujcky").select("*").order("datum_od", { ascending: false });
      }).then(function (r) { if (r.error) throw r.error; return r.data; });
    },

    addTrip: function (trip) {
      if (!configured) {
        var t = demoTrips(); trip.id = Date.now(); t.push(trip); demoSave(t);
        return Promise.resolve(trip);
      }
      return loadSupabase().then(function (c) { return c.from("pujcky").insert(trip).select().single(); })
        .then(function (r) { if (r.error) throw r.error; return r.data; });
    },

    updateTrip: function (id, data) {
      if (!configured) {
        var t = demoTrips().map(function (x) { return x.id === id ? Object.assign(x, data) : x; });
        demoSave(t);
        return Promise.resolve();
      }
      return loadSupabase().then(function (c) { return c.from("pujcky").update(data).eq("id", id); })
        .then(function (r) { if (r.error) throw r.error; });
    }
  };

  // Srozumitelné chybové hlášky
  Auth.errorText = function (e) {
    var m = (e && e.message) || "";
    if (/Invalid login/i.test(m)) return "Nesprávný e-mail nebo heslo.";
    if (/already registered|already been registered/i.test(m)) return "Tento e-mail už je zaregistrovaný. Zkuste se přihlásit.";
    if (/Password should be/i.test(m)) return "Heslo musí mít alespoň 6 znaků.";
    if (/Email not confirmed/i.test(m)) return "Nejdřív prosím potvrďte registraci odkazem v e-mailu.";
    return m || "Něco se nepovedlo. Zkuste to prosím znovu.";
  };

  window.HeliosAuth = Auth;
})();
