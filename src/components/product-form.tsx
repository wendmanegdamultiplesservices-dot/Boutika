import { Field, SubmitButton } from "@/components/form";
import { PhotoInput } from "@/components/photo-input";
import type { ProductWithImage } from "@/server/repositories/products";

/** Formulaire produit partagé entre la création et la modification. */
export function ProductForm({
  action,
  product,
  submitLabel,
  photoUrl,
}: {
  action: (formData: FormData) => void | Promise<void>;
  product?: ProductWithImage | null;
  submitLabel: string;
  photoUrl?: string | null;
}) {
  return (
    <form action={action} className="space-y-5">
      {product ? <input type="hidden" name="productId" value={product.id} /> : null}

      <Field
        label="Nom du produit"
        name="name"
        defaultValue={product?.name}
        placeholder="Robe en wax"
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Prix de vente (FCFA)"
          name="price"
          type="number"
          inputMode="numeric"
          defaultValue={product ? String(product.price) : ""}
          placeholder="15000"
          hint="Montant entier, sans décimale."
        />
        <Field
          label="Prix barré (optionnel)"
          name="compareAtPrice"
          type="number"
          inputMode="numeric"
          required={false}
          defaultValue={product?.compareAtPrice ? String(product.compareAtPrice) : ""}
          placeholder="20000"
          hint="Doit être supérieur au prix de vente."
        />
        <Field
          label="Prix d'achat (optionnel)"
          name="costPrice"
          type="number"
          inputMode="numeric"
          required={false}
          defaultValue={product?.costPrice ? String(product.costPrice) : ""}
          placeholder="9000"
          hint="Sert à calculer ta marge. Jamais affiché aux clients."
        />
        <Field
          label="Stock disponible"
          name="stock"
          type="number"
          inputMode="numeric"
          defaultValue={product ? String(product.stock) : "0"}
          placeholder="10"
        />
      </div>

      <div>
        <label htmlFor="field-description" className="block text-sm font-medium text-ink">
          Description (optionnelle)
        </label>
        <textarea
          id="field-description"
          name="description"
          rows={4}
          defaultValue={product?.description ?? ""}
          placeholder="Matière, taille, couleurs disponibles…"
          className="mt-1.5 w-full rounded-xl border border-sand bg-white px-4 py-3 text-base
                     text-ink placeholder:text-muted/60 focus:border-forest focus:outline-none
                     focus:ring-2 focus:ring-forest/20"
        />
      </div>

      <PhotoInput initialUrl={photoUrl ?? null} />

      <label className="flex items-start gap-3 rounded-xl border border-sand bg-white p-4">
        <input
          type="checkbox"
          name="isActive"
          defaultChecked={product ? product.isActive : true}
          className="mt-0.5 size-5 rounded border-sand text-forest focus:ring-forest"
        />
        <span className="text-sm">
          <span className="font-medium">Visible sur ma boutique</span>
          <span className="mt-0.5 block text-xs text-muted">
            Décoche pour masquer temporairement le produit (il reste dans ton espace).
          </span>
        </span>
      </label>

      <SubmitButton>{submitLabel}</SubmitButton>
    </form>
  );
}
