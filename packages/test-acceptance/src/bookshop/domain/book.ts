import {
  AggregateRoot,
  type AggregateData,
  DomainError,
} from "@litmus-ts/core";
import type { PrefixedUlid } from "@litmus-ts/core/id";

export type BookId = PrefixedUlid<"book">;

export class BookNotFound extends DomainError<"BOOK_NOT_FOUND"> {
  constructor(title: string) {
    super("BOOK_NOT_FOUND", `No book found with title: ${title}`);
  }
}

interface BookData extends AggregateData<BookId> {
  title: string;
  author: string;
  price: number;
}

export class Book extends AggregateRoot<BookData, BookId> {
  get title(): string {
    return this.data.title;
  }

  get author(): string {
    return this.data.author;
  }

  get price(): number {
    return this.data.price;
  }
}
