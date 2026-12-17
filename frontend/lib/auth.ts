export interface AuthUser {
  id: number;
  fullName: string;
  email: string;
  roles: string[];
}

export interface AuthResponse {
  token: string;
  expiresAt: string;
  user: AuthUser;
}

function isAuthResponse(value: unknown): value is AuthResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const data = value as Record<string, unknown>;

  if (
    typeof data.token !== "string" ||
    typeof data.expiresAt !== "string" ||
    typeof data.user !== "object" ||
    data.user === null
  ) {
    return false;
  }

  const user = data.user as Record<string, unknown>;

  return (
    typeof user.id === "number" &&
    typeof user.fullName === "string" &&
    typeof user.email === "string" &&
    Array.isArray(user.roles) &&
    user.roles.every((role: unknown) => typeof role === "string")
  );
}

const API_URL = process.env.NEXT_PUBLIC_API_URL;

export async function login(
  email: string,
  password: string
): Promise<AuthResponse> {
  if (!API_URL) {
    throw new Error(
      "Orion Bank is not configured correctly. Please contact support."
    );
  }

  let response: Response;

  try {
    response = await fetch(`${API_URL}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new Error(
      typeof navigator !== "undefined" && !navigator.onLine
        ? "You're currently offline. Check your internet connection and try again."
        : "We couldn't connect to Orion Bank. Please try again in a moment."
    );
  }

  let data: Record<string, unknown> = {};

  try {
    data = await response.json();
  } catch {
    if (!response.ok) {
      throw new Error(
        "Orion Bank is temporarily unavailable. Please try again in a moment."
      );
    }

    throw new Error("We received an unexpected response. Please try again.");
  }

  if (!response.ok) {
    const message =
      typeof data.message === "string" &&
      !data.message.includes("System.") &&
      !data.message.includes(" at ")
        ? data.message
        : response.status >= 500
          ? "Orion Bank is temporarily unavailable. Please try again in a moment."
          : "Login failed. Please check your details and try again.";

    throw new Error(message);
  }

  if (!isAuthResponse(data)) {
    throw new Error("We received an unexpected response. Please try again.");
  }

  return data;
}
