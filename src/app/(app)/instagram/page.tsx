import { InboxView } from "@/components/InboxView";
export default function InstagramPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) { return <InboxView searchParams={searchParams} channel="instagram" />; }
