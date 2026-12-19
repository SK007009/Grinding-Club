# Design

Extend the existing PDF extraction contract with optional source regions and option images. Request normalized page coordinates from the vision provider and render crops locally with PDF.js. Keep manual cropping available. Preserve incomplete drafts and explicitly surface uncertainty. Join adjacent page fragments where the model identifies a continuation. Render tables through the existing math renderer and allow source crops for complex layouts. Test normalization, merging, persistence and rendering with synthetic fixtures.
