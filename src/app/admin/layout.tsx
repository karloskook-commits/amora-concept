
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import AdminNav from "@/components/AdminNav";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await currentUser();

  if (!user) {
    redirect("/login");
  }

  if (user.role !== "ADMIN") {
    redirect("/conta");
  }

  return (
    <div className="admin-layout">
      <div className="admin-nav-container">
        <AdminNav />
      </div>

      <div className="admin-page-content">
        {children}
      </div>
    </div>
  );
}
