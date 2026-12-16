import { NextResponse } from "next/server";

import { createBook } from "@/app/lib/services/book-service";
import { syncPlayCatalogueAfterResponse } from "@/app/lib/services/playCatalogueSync";

export async function POST(request: Request) {
  try {
    const body = await request.json();

    const book = await createBook(body);
    syncPlayCatalogueAfterResponse();

    return NextResponse.json(book);
  } catch (error) {
    console.error(error);

    return NextResponse.json(
      {
        message: "Unable to save book",
      },
      {
        status: 500,
      }
    );
  }
}
