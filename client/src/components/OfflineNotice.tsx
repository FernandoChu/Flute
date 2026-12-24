/** In place of a page that needs a connection */
export default function OfflineNotice({ children }: { children: string }) {
  return (
    <div className="px-6 py-20 text-center">
      <div className="display mb-2 text-[22px] text-ink">You're offline.</div>
      <p className="m-0 text-ink-soft">{children}</p>
    </div>
  );
}
