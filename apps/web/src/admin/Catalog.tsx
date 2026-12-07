import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError, api, del, patch, post, put } from "../api";
import { useLoad } from "../hooks";
import { useAuth } from "../auth";
import { ErrorBox, Loading, PageHead } from "../ui";
import { VENDOR_PARTNER_LABELS, VENDOR_PARTNER_STATUSES, type VendorPartnerStatus } from "@vivaha/shared/src/enums";

type Service = { id: string; slug: string; name: string; sort: number; active: boolean };
type Vendor = { id: string; serviceId: string; name: string; area: string | null; about: string | null; phone: string | null; priceNotes: string | null; budgetRange: string | null; partnerStatus: VendorPartnerStatus; adminNotes: string | null; isDemo: boolean; active: boolean };

function useServices() {
  return useLoad<{ services: Service[] }>("/api/admin/services");
}

// ---------------- Vendors and services ----------------
export function Vendors() {
  const svc = useServices();
  const [serviceId, setServiceId] = useState("");
  const list = useLoad<{ vendors: Vendor[] }>(`/api/admin/vendors${serviceId ? `?serviceId=${serviceId}` : ""}`);
  const [edit, setEdit] = useState<Partial<Vendor> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setMsg(null);
    try {
      const r = (await fn()) as { message?: string } | undefined;
      setMsg(r?.message ?? ok);
      void list.reload();
      void svc.reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  const names = new Map(svc.data?.services.map((s) => [s.id, s.name]));

  return (
    <div className="page">
      <PageHead
        title="Vendors"
        what="Only vendors listed here are recommended by the AI. Phone and price notes are admin only: families and the AI never see them."
      />
      {msg && <div className="notice">{msg}</div>}
      <div className="row">
        <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} style={{ width: "auto" }}>
          <option value="">All services</option>
          {svc.data?.services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button className="btn" onClick={() => setEdit({ serviceId: serviceId || svc.data?.services[0]?.id, isDemo: false, active: true })}>
          + Add vendor
        </button>
      </div>

      {edit && (
        <VendorForm
          v={edit}
          services={svc.data?.services ?? []}
          onCancel={() => setEdit(null)}
          onSave={(v) =>
            act(async () => {
              const { id, ...body } = v;
              if (id) await patch(`/api/admin/vendors/${id}`, body);
              else await post("/api/admin/vendors", body);
              setEdit(null);
            }, "Vendor saved.")
          }
        />
      )}

      <ErrorBox error={list.error} retry={list.reload} />
      {!list.data ? (
        <Loading />
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Vendor</th>
                <th>Service</th>
                <th>Phone (admin)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data.vendors.map((v) => (
                <tr key={v.id} style={v.active ? {} : { opacity: 0.55 }}>
                  <td>
                    <b>{v.name}</b> {v.isDemo && <span className="pill demo">Demo</span>} {!v.active && <span className="pill red">Off</span>}{" "}
                    {!v.isDemo && v.partnerStatus !== "partner" && <span className="pill">{VENDOR_PARTNER_LABELS[v.partnerStatus]}</span>}
                    <div className="small muted">
                      {v.area}
                      {v.budgetRange ? ` · ${v.budgetRange}` : " · no budget set"}
                    </div>
                  </td>
                  <td>{names.get(v.serviceId)}</td>
                  <td>{v.phone ?? "-"}</td>
                  <td>
                    <div className="row">
                      <button className="linklike" onClick={() => setEdit(v)}>
                        Edit
                      </button>
                      <button
                        className="linklike"
                        onClick={() => {
                          const text = window.prompt(`Instruction for the AI about ${v.name} (e.g. "Good for budget weddings")`);
                          if (text) void act(() => post(`/api/admin/vendors/${v.id}/ai-notes`, { text }), "AI note added.");
                        }}
                      >
                        AI note
                      </button>
                      <button
                        className="linklike"
                        style={{ color: "var(--danger)" }}
                        onClick={() => window.confirm(`Delete ${v.name}?`) && act(() => del(`/api/admin/vendors/${v.id}`), "Deleted.")}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small muted">
        Sample photos for a vendor are added on the <Link to="/admin/images">Images</Link> page.
      </p>

      <ServicesBlock services={svc.data?.services ?? []} act={act} />
    </div>
  );
}

function VendorForm({ v, services, onSave, onCancel }: { v: Partial<Vendor>; services: Service[]; onSave: (v: Partial<Vendor>) => void; onCancel: () => void }) {
  const [f, setF] = useState(v);
  const set = (k: keyof Vendor, val: unknown) => setF({ ...f, [k]: val });
  return (
    <form
      className="card gold"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          id: f.id,
          serviceId: f.serviceId,
          name: f.name ?? "",
          area: f.area || null,
          about: f.about || null,
          phone: f.phone || null,
          priceNotes: f.priceNotes || null,
          budgetRange: f.budgetRange || null,
          partnerStatus: f.partnerStatus ?? "not_contacted",
          adminNotes: f.adminNotes || null,
          isDemo: Boolean(f.isDemo),
          active: f.active !== false,
        });
      }}
    >
      <h2>{f.id ? "Edit vendor" : "New vendor"}</h2>
      <div className="grid2">
        <label className="field">
          Service
          <select value={f.serviceId} onChange={(e) => set("serviceId", e.target.value)}>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Name
          <input type="text" value={f.name ?? ""} maxLength={120} onChange={(e) => set("name", e.target.value)} />
        </label>
        <label className="field">
          Area
          <input type="text" value={f.area ?? ""} maxLength={120} onChange={(e) => set("area", e.target.value)} />
        </label>
        <label className="field">
          Phone <span className="hint">Admin only</span>
          <input type="tel" value={f.phone ?? ""} maxLength={20} onChange={(e) => set("phone", e.target.value)} />
        </label>
      </div>
      <label className="field">
        About <span className="hint">The AI reads this to pick vendors; families see vendors only as cards in chat</span>
        <textarea value={f.about ?? ""} maxLength={500} onChange={(e) => set("about", e.target.value)} />
      </label>
      <label className="field">
        Usual budget <span className="hint">Families see this on the vendor card in chat, e.g. “₹40,000 to ₹1.5 lakh”</span>
        <input type="text" value={f.budgetRange ?? ""} maxLength={80} onChange={(e) => set("budgetRange", e.target.value)} />
      </label>
      <label className="field">
        Price notes <span className="hint">Admin only, never shown</span>
        <textarea value={f.priceNotes ?? ""} maxLength={1000} onChange={(e) => set("priceNotes", e.target.value)} />
      </label>
      <label className="field">
        Have we talked to them? <span className="hint">Admin only</span>
        <select value={f.partnerStatus ?? "not_contacted"} onChange={(e) => set("partnerStatus", e.target.value)}>
          {VENDOR_PARTNER_STATUSES.map((p) => (
            <option key={p} value={p}>
              {VENDOR_PARTNER_LABELS[p]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Admin notes <span className="hint">Admin only: address, website, Google rating, who you spoke to</span>
        <textarea value={f.adminNotes ?? ""} maxLength={2000} onChange={(e) => set("adminNotes", e.target.value)} />
      </label>
      <label className="check">
        <input type="checkbox" checked={Boolean(f.isDemo)} onChange={(e) => set("isDemo", e.target.checked)} /> Demo vendor (made-up, for testing)
      </label>
      <label className="check">
        <input type="checkbox" checked={f.active !== false} onChange={(e) => set("active", e.target.checked)} /> Active (shown and recommended)
      </label>
      <div className="row">
        <button className="btn" disabled={!f.name?.trim() || !f.serviceId}>
          Save
        </button>
        <button type="button" className="btn secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ServicesBlock({ services, act }: { services: Service[]; act: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  return (
    <div className="card">
      <h2>Services</h2>
      <p className="small muted">A new service appears for every family, with its own chat. Switching one off hides it everywhere.</p>
      {services.map((s) => (
        <div key={s.id} className="row between">
          <span style={s.active ? {} : { color: "var(--muted)" }}>
            {s.name} <span className="small muted">({s.slug})</span>
          </span>
          <span className="row">
            <button
              className="linklike small"
              onClick={() => {
                const n = window.prompt("New name", s.name);
                if (n) void act(() => patch(`/api/admin/services/${s.id}`, { name: n }), "Renamed.");
              }}
            >
              Rename
            </button>
            <button className="linklike small" onClick={() => act(() => patch(`/api/admin/services/${s.id}`, { active: !s.active }), "Saved.")}>
              {s.active ? "Switch off" : "Switch on"}
            </button>
          </span>
        </div>
      ))}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          void act(() => post("/api/admin/services", { slug, name }), "Service added.").then(() => (setSlug(""), setName("")));
        }}
      >
        <input type="text" placeholder="Name, e.g. Mehendi" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
        <input
          type="text"
          placeholder="slug, e.g. mehendi"
          value={slug}
          onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z_]/g, ""))}
          style={{ flex: 1 }}
        />
        <button className="btn small" disabled={!slug || !name}>
          Add service
        </button>
      </form>
    </div>
  );
}

// ---------------- Learn ----------------
export function LearnList() {
  const svc = useServices();
  return (
    <div className="page">
      <PageHead title="Learn articles" what="One guide per service. Families see only published ones." />
      {!svc.data ? (
        <Loading />
      ) : (
        <div className="list">
          {svc.data.services.map((s) => (
            <Link key={s.id} to={`/admin/learn/${s.slug}`} className="chev">
              {s.name}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

type ArticleForm = { title: string; intro: string; priceRange: string; steps: string; faq: string; imageIds: string[]; published: boolean };

export function LearnEditor() {
  const { slug = "" } = useParams();
  const { data, error } = useLoad<{ service: Service; article: null | { title: string; intro: string; priceRange: string | null; steps: string[]; faq: { q: string; a: string }[]; imageIds: string[]; published: boolean } }>(
    `/api/admin/learn/${slug}`,
  );
  const imgs = useLoad<{ images: Img[] }>("/api/admin/images");
  const [f, setF] = useState<ArticleForm | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    const a = data.article;
    setF({
      title: a?.title ?? `${data.service.name} guide`,
      intro: a?.intro ?? "",
      priceRange: a?.priceRange ?? "",
      steps: (a?.steps ?? []).join("\n"),
      faq: (a?.faq ?? []).map((x) => `Q: ${x.q}\nA: ${x.a}`).join("\n\n"),
      imageIds: a?.imageIds ?? [],
      published: a?.published ?? false,
    });
  }, [data]);

  if (error) return <div className="page"><ErrorBox error={error} /></div>;
  if (!f || !data) return <div className="page"><Loading /></div>;

  function parseFaq(s: string) {
    return s
      .split(/\n\s*\n/)
      .map((block) => {
        const q = /Q:\s*([\s\S]*?)(?:\nA:|$)/.exec(block)?.[1]?.trim();
        const a = /A:\s*([\s\S]*)/.exec(block)?.[1]?.trim();
        return q && a ? { q, a } : null;
      })
      .filter((x): x is { q: string; a: string } => x !== null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f) return;
    try {
      await put(`/api/admin/learn/${slug}`, {
        title: f.title,
        intro: f.intro,
        priceRange: f.priceRange || null,
        steps: f.steps.split("\n").map((s) => s.trim()).filter(Boolean),
        faq: parseFaq(f.faq),
        imageIds: f.imageIds,
        published: f.published,
      });
      setMsg("Saved.");
    } catch (e2) {
      setMsg((e2 as ApiError).message);
    }
  }

  const serviceImgs = imgs.data?.images.filter((i) => i.serviceId === data.service.id || f.imageIds.includes(i.id)) ?? [];

  return (
    <form className="page" onSubmit={save}>
      <PageHead title={`Learn: ${data.service.name}`} back={{ to: "/admin/learn", label: "All articles" }} />
      <label className="field">
        Title
        <input type="text" value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </label>
      <label className="field">
        Short explanation
        <textarea value={f.intro} maxLength={1000} onChange={(e) => setF({ ...f, intro: e.target.value })} />
      </label>
      <label className="field">
        Usual price range <span className="hint">A rough range only, e.g. “₹40,000 to ₹2 lakh”. No promises.</span>
        <input type="text" value={f.priceRange} maxLength={120} onChange={(e) => setF({ ...f, priceRange: e.target.value })} />
      </label>
      <label className="field">
        Booking steps <span className="hint">One step per line</span>
        <textarea value={f.steps} rows={6} onChange={(e) => setF({ ...f, steps: e.target.value })} />
      </label>
      <label className="field">
        Questions and answers <span className="hint">Write “Q: …” then “A: …”, with a blank line between pairs</span>
        <textarea value={f.faq} rows={8} onChange={(e) => setF({ ...f, faq: e.target.value })} />
      </label>
      <div className="field" style={{ fontWeight: 600 }}>
        Sample photos <span className="hint">Tick photos to show. Upload more on the Images page (tag them with this service).</span>
        <div className="thumbs">
          {serviceImgs.map((i) => (
            <label key={i.id} className="stack" style={{ alignItems: "center" }}>
              <img src={i.url} alt={i.caption ?? ""} />
              <input
                type="checkbox"
                checked={f.imageIds.includes(i.id)}
                onChange={(e) => setF({ ...f, imageIds: e.target.checked ? [...f.imageIds, i.id] : f.imageIds.filter((x) => x !== i.id) })}
              />
            </label>
          ))}
          {serviceImgs.length === 0 && <span className="muted small">No photos for this service yet.</span>}
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={f.published} onChange={(e) => setF({ ...f, published: e.target.checked })} /> Published (families can see it)
      </label>
      {msg && <div className="notice">{msg}</div>}
      <button className="btn">Save article</button>
    </form>
  );
}

// ---------------- Images ----------------
type Img = { id: string; url: string; caption: string | null; license: string | null; serviceId: string | null; vendorId: string | null; isDemo: boolean };

/** Shrink in the browser (max 1600px, JPEG ~0.82) so the Worker never resizes anything. */
async function compress(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Could not read this image."))), "image/jpeg", 0.82));
}

export function Images() {
  const { config } = useAuth();
  const photosEnabled = config.photosEnabled;
  const svc = useServices();
  const vendors = useLoad<{ vendors: Vendor[] }>("/api/admin/vendors");
  const { data, error, reload } = useLoad<{ images: Img[] }>("/api/admin/images");
  const [file, setFile] = useState<File | null>(null);
  const [serviceId, setServiceId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [caption, setCaption] = useState("");
  const [license, setLicense] = useState("");
  const [isDemo, setIsDemo] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setMsg(null);
    try {
      const blob = await compress(file);
      const fd = new FormData();
      fd.append("file", new File([blob], "image.jpg", { type: "image/jpeg" }));
      if (serviceId) fd.append("serviceId", serviceId);
      if (vendorId) fd.append("vendorId", vendorId);
      fd.append("caption", caption);
      fd.append("license", license);
      fd.append("isDemo", String(isDemo));
      await api("/api/admin/images", "POST", fd);
      setMsg(`Uploaded (${Math.round(blob.size / 1024)} KB).`);
      setFile(null);
      setCaption("");
      void reload();
    } catch (e2) {
      setMsg((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const svcName = new Map(svc.data?.services.map((s) => [s.id, s.name]));
  const vendorName = new Map(vendors.data?.vendors.map((v) => [v.id, v.name]));

  return (
    <div className="page">
      <PageHead title="Images" what="Sample photos for vendors and Learn articles. Photos are shrunk on this device before upload." />
      {!photosEnabled && (
        <div className="notice">Photo upload is off: no photo storage is set up yet. Add the CLOUDINARY_URL secret in GitHub (or turn on Cloudflare R2), then run the deploy again.</div>
      )}
      <form className="card" onSubmit={upload}>
        <h2>Upload a photo</h2>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <div className="grid2">
          <label className="field">
            Service
            <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              <option value="">None</option>
              {svc.data?.services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Vendor
            <select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
              <option value="">None</option>
              {vendors.data?.vendors
                .filter((v) => !serviceId || v.serviceId === serviceId)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <label className="field">
          Caption
          <input type="text" value={caption} maxLength={200} onChange={(e) => setCaption(e.target.value)} />
        </label>
        <label className="field">
          License / source <span className="hint">e.g. “Unsplash, free license” or “Own photo”</span>
          <input type="text" value={license} maxLength={200} onChange={(e) => setLicense(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={isDemo} onChange={(e) => setIsDemo(e.target.checked)} /> Demo photo (not a real vendor’s work)
        </label>
        {msg && <div className="notice">{msg}</div>}
        <button className="btn" disabled={!file || busy || !photosEnabled}>
          {busy ? "Uploading…" : "Upload"}
        </button>
      </form>
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : (
        <div className="grid2">
          {data.images.map((i) => (
            <div key={i.id} className="card" style={{ padding: 8 }}>
              <img src={i.url} alt={i.caption ?? ""} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 8 }} loading="lazy" />
              <span className="small">{i.caption}</span>
              <span className="small muted">
                {[i.serviceId && svcName.get(i.serviceId), i.vendorId && vendorName.get(i.vendorId)].filter(Boolean).join(" · ")}
                {i.isDemo && " · demo"}
              </span>
              <button
                className="linklike small"
                style={{ color: "var(--danger)", alignSelf: "flex-start" }}
                onClick={async () => {
                  if (window.confirm("Delete this photo?")) {
                    await del(`/api/admin/images/${i.id}`).catch((e) => setMsg((e as Error).message));
                    void reload();
                  }
                }}
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
