from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.money import DecimalStr
from app.core.unicode_norm import normalize_optional_text, normalize_required_name
from app.modules.persons.models import Person


class PersonRefDTO(BaseModel):
    id: int
    name_kn: str
    extra_name: str | None = None
    search_alias: str | None = None

    @classmethod
    def from_model(cls, person: Person) -> PersonRefDTO:
        return cls(
            id=person.id,
            name_kn=person.name_kn,
            extra_name=person.extra_name,
            search_alias=person.search_alias,
        )


class PersonSummaryDTO(BaseModel):
    id: int
    name_kn: str
    extra_name: str | None
    search_alias: str | None
    notes: str | None
    version: int
    active_loan_count: int
    completed_loan_count: int
    total_loans: int
    active_outstanding: DecimalStr
    created_at: str
    updated_at: str


class PersonSearchResponse(BaseModel):
    items: list[PersonSummaryDTO]


class NewPersonInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name_kn: str = Field(min_length=1, max_length=200)
    extra_name: str | None = Field(default=None, max_length=200)
    search_alias: str | None = Field(default=None, max_length=200)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("name_kn")
    @classmethod
    def _norm_name_kn(cls, value: str) -> str:
        return normalize_required_name(value, "Kannada name", max_len=120)

    @field_validator("extra_name")
    @classmethod
    def _norm_extra_name(cls, value: str | None) -> str | None:
        return normalize_optional_text(value, "Extra name", max_len=120)

    @field_validator("search_alias")
    @classmethod
    def _norm_alias(cls, value: str | None) -> str | None:
        return normalize_optional_text(value, "Search alias", max_len=120)

    @field_validator("notes")
    @classmethod
    def _norm_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value, "Notes", max_len=500)


class UpdatePersonRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    name_kn: str | None = Field(default=None, max_length=200)
    extra_name: str | None = Field(default=None, max_length=200)
    search_alias: str | None = Field(default=None, max_length=200)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("name_kn")
    @classmethod
    def _norm_name_kn(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return normalize_required_name(value, "Kannada name", max_len=120)

    @field_validator("extra_name")
    @classmethod
    def _norm_extra_name(cls, value: str | None) -> str | None:
        return normalize_optional_text(value, "Extra name", max_len=120)

    @field_validator("search_alias")
    @classmethod
    def _norm_alias(cls, value: str | None) -> str | None:
        return normalize_optional_text(value, "Search alias", max_len=120)

    @field_validator("notes")
    @classmethod
    def _norm_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value, "Notes", max_len=500)
