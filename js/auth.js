import { getSupabaseConfig, DEFAULT_SUPABASE_URL, DEFAULT_SUPABASE_KEY } from './config.js';
import { Repo } from './store.js';
import { render, toast } from './ui.js';

/**
 * =========================================================================
 * MÓDULO 5: AUTENTICACIÓN Y BOOT
 * =========================================================================
 */
export async function doLogout() {
  if (Repo.supabase) {
    try { await Repo.supabase.auth.signOut(); } catch (_) {}
  }
  Repo.isCloud = false;
  Repo.currentAuthUser = null;
  Repo.currentMember = null;
  Repo.supabase = null;
  document.getElementById('appShell').style.display = 'none';
  showAuthScreen();
}

export function showSetupError(msg) {
  const el = document.getElementById('setupError');
  if (el) { el.textContent = msg; el.classList.add('show'); }
}

export function showAuthError(msg) {
  const el = document.getElementById('authError');
  if (el) { el.textContent = msg; el.classList.add('show'); }
}

export function showSetupScreen() {
  const root = document.getElementById('authRoot');
  root.innerHTML = `
    <div class="auth-overlay">
      <div class="auth-card">
        <div class="auth-title">Configuración inicial</div>
        <div class="auth-sub">Pega tu Publishable key de Supabase para activar la sincronización en la nube.</div>
        <div id="setupError" class="auth-error"></div>
        <form id="setupForm">
          <div class="form-group">
            <label class="form-label">Project URL</label>
            <input class="form-control" name="url" value="${DEFAULT_SUPABASE_URL}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Publishable key</label>
            <input class="form-control" name="key" placeholder="sb_publishable_..." required>
            <div class="help-text">Encuéntrala en Supabase → Settings → API Keys → Publishable key. Nunca uses la Secret key.</div>
          </div>
          <div class="btn-group">
            <button class="btn btn-primary" type="submit" style="flex:1;">Guardar y conectar</button>
            <button class="btn btn-outline" type="button" id="setupLocal">Usar en modo local</button>
          </div>
        </form>
      </div>
    </div>
  `;
  document.getElementById('setupForm').onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const url = fd.get('url').trim();
    const key = fd.get('key').trim();
    if (key.length < 30) {
      showSetupError('La key parece incompleta');
      return;
    }
    localStorage.setItem('supabase_url', url);
    localStorage.setItem('supabase_publishable_key', key);
    location.reload();
  };
  document.getElementById('setupLocal').onclick = () => {
    const url = new URL(location.href);
    url.searchParams.set('local', '1');
    location.href = url.toString();
  };
}

export function showAuthScreen() {
  const root = document.getElementById('authRoot');
  root.innerHTML = `
    <div class="auth-overlay">
      <div class="auth-card">
        <div class="auth-title">Presupuesto Familiar</div>
        <div class="auth-sub">Ingresa con tu cuenta para sincronizar con Eli/Miguel.</div>
        <div id="authError" class="auth-error"></div>
        <form id="loginForm">
          <div class="form-group">
            <label class="form-label">Correo</label>
            <input class="form-control" type="email" name="email" required autocomplete="username">
          </div>
          <div class="form-group">
            <label class="form-label">Contraseña</label>
            <input class="form-control" type="password" name="password" required autocomplete="current-password">
          </div>
          <button class="btn btn-primary" type="submit" style="width:100%;">Entrar</button>
        </form>
        <div class="help-text" style="margin-top:12px;text-align:center;">
          <button class="btn btn-ghost btn-sm" id="authLocalMode">Usar solo en este dispositivo</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const email = fd.get('email').trim();
    const password = fd.get('password');
    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Entrando...';
    try {
      const { data, error } = await Repo.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await afterLogin(data.user);
    } catch (err) {
      showAuthError(err.message || 'Error al iniciar sesión');
      btn.disabled = false;
      btn.textContent = 'Entrar';
    }
  };
  document.getElementById('authLocalMode').onclick = () => {
    const url = new URL(location.href);
    url.searchParams.set('local', '1');
    location.href = url.toString();
  };
}

export async function afterLogin(authUser) {
  Repo.currentAuthUser = authUser;
  const { data: member, error: mErr } = await Repo.supabase
    .from('app_members')
    .select('user_id, display_name')
    .eq('user_id', authUser.id)
    .maybeSingle();
  if (mErr) throw mErr;
  if (!member) {
    await Repo.supabase.auth.signOut();
    throw new Error('Tu usuario no está autorizado. Pide que te agreguen en app_members.');
  }
  Repo.currentMember = {
    id: member.display_name === 'Eli' ? 'eli' : 'miguel',
    name: member.display_name,
    user_id: member.user_id
  };
  await Repo.loadFromCloud();
  if (Repo._needsInitialPush) {
    await Repo.pushCloud({ force: true });
    Repo._needsInitialPush = false;
  }
  document.getElementById('authRoot').innerHTML = '';
  document.getElementById('appShell').style.display = 'block';
  render();
}

export async function boot() {
  Repo.loadLocal();
  const config = getSupabaseConfig();

  if (!config) {
    if (new URLSearchParams(location.search).get('local') === '1') {
      document.getElementById('authRoot').innerHTML = '';
      document.getElementById('appShell').style.display = 'block';
      render();
      return;
    }
    showSetupScreen();
    return;
  }

  Repo.initCloud(config);
  document.getElementById('authRoot').innerHTML = `
    <div class="auth-overlay">
      <div class="auth-card" style="text-align:center;">
        <div class="auth-title">Cargando...</div>
        <div class="auth-sub">Conectando con la nube</div>
      </div>
    </div>
  `;

  try {
    const { data: { session } } = await Repo.supabase.auth.getSession();
    if (session && session.user) {
      await afterLogin(session.user);
    } else {
      showAuthScreen();
    }
  } catch (err) {
    showAuthScreen();
    setTimeout(() => showAuthError(err.message || 'Error'), 100);
  }

  Repo.supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      document.getElementById('appShell').style.display = 'none';
      showAuthScreen();
    }
  });
}
