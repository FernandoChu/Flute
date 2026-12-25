import { useQuery } from "@tanstack/react-query";

interface FluteVersion {
  /** Empty when it was built without git, as with Docker */
  commit: string;
  date: string;
}

/** What this device is running. `vite.config.ts` puts it in the page. */
const current = parse(
  document.querySelector<HTMLMetaElement>('meta[name="flute-version"]')?.content,
);

function parse(text = ""): FluteVersion | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function fetchServerVersion(): Promise<FluteVersion> {
  const response = await fetch("/version.json", { cache: "no-store" });
  const version = response.ok ? parse(await response.text()) : null;
  if (!version) throw new Error("The server didn't say its version");
  return version;
}

function describe({ commit, date }: FluteVersion): string {
  const time = new Date(date).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return commit ? `${commit} (${time})` : time;
}

/** The version of Flute on this device, and whether the server has another */
export default function Version() {
  const { data: server, isError } = useQuery({
    queryKey: ["server-version"],
    queryFn: fetchServerVersion,
    // Only the built client has the file
    enabled: import.meta.env.PROD,
    retry: false,
  });
  if (!current) return null;

  const isSame =
    server && server.commit === current.commit && server.date === current.date;
  return (
    <div className="sans text-center text-[13px] text-ink-soft">
      <p className="m-0">Flute {describe(current)}</p>
      <div role="status">
        {isSame && "The same version as the server"}
        {isError && "Couldn't check which version the server has"}
        {server && !isSame && (
          <>
            <p className="m-0">The server has {describe(server)}</p>
            <button className="btn mt-2" onClick={() => location.reload()}>
              Update this device
            </button>
          </>
        )}
      </div>
    </div>
  );
}
