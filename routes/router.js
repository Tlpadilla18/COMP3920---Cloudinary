const router = require('express').Router();

const database = include('databaseConnectionMongoDB');
const ObjectId = require('mongodb').ObjectId;

const { v4: uuid } = require('uuid');
const bcrypt = require('bcrypt');
const saltRounds = 12;

const cloudinary = require('cloudinary').v2;
cloudinary.config({
	cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
	api_key: process.env.CLOUDINARY_CLOUD_KEY,
	api_secret: process.env.CLOUDINARY_CLOUD_SECRET
});

const multer = require('multer');
const storage = multer.memoryStorage();
const upload = multer({ storage: storage });

const mongodb_database = process.env.REMOTE_MONGODB_DATABASE;
const userCollection = database.db(mongodb_database).collection('users');
const petCollection = database.db(mongodb_database).collection('pets');

const Joi = require("joi");
const mongoSanitize = require('express-mongo-sanitize');

// Hack for express 5.x not setting req.query as writable
router.use((req, _res, next) => {
	Object.defineProperty(req, 'query', {
		...Object.getOwnPropertyDescriptor(req, 'query'),
		value: req.query,
		writable: true,
	});
	next();
});

router.use(mongoSanitize({ replaceWith: '%' }));

router.get('/', async (req, res) => {
	console.log("page hit");

	try {
		const users = await userCollection
			.find()
			.project({ first_name: 1, last_name: 1, email: 1, image_id: 1, image_url: 1, _id: 1 })
			.toArray();

		if (users === null) {
			res.render('error', { message: 'Error connecting to MongoDB' });
			return;
		}

		users.map((item) => {
			item.user_id = item._id;
			return item;
		});

		res.render('index', { allUsers: users });
	}
	catch (ex) {
		res.render('error', { message: 'Error connecting to MongoDB' });
		console.log(ex);
	}
});

router.get('/pic', async (req, res) => {
	res.send('<form action="picUpload" method="post" enctype="multipart/form-data">'
		+ '<p>Public ID: <input type="text" name="title"/></p>'
		+ '<p>Image: <input type="file" name="image"/></p>'
		+ '<p><input type="submit" value="Upload"/></p>'
		+ '</form>');
});

router.post('/picUpload', upload.single('image'), async (req, res) => {
	try {
		if (!req.file) {
			return res.render('error', { message: 'No file uploaded' });
		}

		const buf64 = req.file.buffer.toString('base64');
		const result = await cloudinary.uploader.upload(
			"data:image/octet-stream;base64," + buf64,
			{ public_id: req.body.title }
		);

		res.send(
			'Done:<br/> <img src="' + result.secure_url + '"/><br/>'
		);
	}
	catch (ex) {
		console.log(ex);
		res.render('error', { message: 'Image upload failed' });
	}
});

router.post('/setPetPic', upload.single('image'), async (req, res) => {
	try {
		const image_uuid = uuid();
		const pet_id = req.body.pet_id;
		const user_id = req.body.user_id;

		const schema = Joi.object({
			pet_id: Joi.string().alphanum().min(24).max(24).required(),
			user_id: Joi.string().alphanum().min(24).max(24).required()
		});

		const validationResult = schema.validate({ pet_id, user_id });
		if (validationResult.error) {
			res.render('error', { message: 'Invalid pet_id or user_id' });
			return;
		}

		if (!req.file) {
			res.render('error', { message: 'No file uploaded' });
			return;
		}

		const buf64 = req.file.buffer.toString('base64');
		const result = await cloudinary.uploader.upload(
			"data:image/octet-stream;base64," + buf64,
			{ public_id: image_uuid }
		);

		await petCollection.updateOne(
			{ _id: new ObjectId(pet_id) },
			{
				$set: {
					image_id: image_uuid,
					image_url: result.secure_url
				}
			}
		);

		res.redirect(`/showPets?id=${user_id}`);
	}
	catch (ex) {
		console.log(ex);
		res.render('error', { message: 'Error uploading pet image' });
	}
});

router.get('/showPets', async (req, res) => {
	console.log("page hit");
	try {
		const user_id = req.query.id;

		const schema = Joi.object({
			user_id: Joi.string().alphanum().min(24).max(24).required()
		});

		const validationResult = schema.validate({ user_id });
		if (validationResult.error) {
			res.render('error', { message: 'Invalid user_id' });
			return;
		}

		const pets = await petCollection.find({ user_id: new ObjectId(user_id) }).toArray();

		if (pets === null) {
			res.render('error', { message: 'Error connecting to MongoDB' });
			return;
		}

		pets.map((item) => {
			item.pet_id = item._id;
			return item;
		});

		res.render('pets', { allPets: pets, user_id: user_id });
	}
	catch (ex) {
		console.log(ex);
		res.render('error', { message: 'Error connecting to MongoDB' });
	}
});

router.get('/deleteUser', async (req, res) => {
	try {
		const user_id = req.query.id;

		const schema = Joi.object({
			user_id: Joi.string().alphanum().min(24).max(24).required()
		});

		const validationResult = schema.validate({ user_id });
		if (validationResult.error) {
			res.render('error', { message: 'Invalid user_id' });
			return;
		}

		await petCollection.deleteMany({ user_id: new ObjectId(user_id) });
		await userCollection.deleteOne({ _id: new ObjectId(user_id) });

		res.redirect("/");
	}
	catch (ex) {
		console.log(ex);
		res.render('error', { message: 'Error connecting to MongoDB' });
	}
});

router.get('/deletePetImage', async (req, res) => {
	try {
		const pet_id = req.query.id;
		const user_id = req.query.user;

		const schema = Joi.object({
			user_id: Joi.string().alphanum().min(24).max(24).required(),
			pet_id: Joi.string().alphanum().min(24).max(24).required(),
		});

		const validationResult = schema.validate({ user_id, pet_id });
		if (validationResult.error) {
			res.render('error', { message: 'Invalid user_id or pet_id' });
			return;
		}

		await petCollection.updateOne(
			{ _id: new ObjectId(pet_id) },
			{ $set: { image_id: null, image_url: null } }
		);

		res.redirect(`/showPets?id=${user_id}`);
	}
	catch (ex) {
		console.log(ex);
		res.render('error', { message: 'Error connecting to MongoDB' });
	}
});

router.post('/addUser', async (req, res) => {
	try {
		const schema = Joi.object({
			first_name: Joi.string().alphanum().min(2).max(50).required(),
			last_name: Joi.string().alphanum().min(2).max(50).required(),
			email: Joi.string().email().min(2).max(150).required(),
			password: Joi.string().min(8).max(30).required()
		});

		const validationResult = schema.validate({
			first_name: req.body.first_name,
			last_name: req.body.last_name,
			email: req.body.email,
			password: req.body.password
		});

		if (validationResult.error) {
			res.render('error', { message: 'Invalid first_name, last_name, email, or password' });
			return;
		}

		const hashedPassword = await bcrypt.hash(req.body.password, saltRounds);

		await userCollection.insertOne({
			first_name: req.body.first_name,
			last_name: req.body.last_name,
			email: req.body.email,
			password: hashedPassword,
			image_id: null,
			image_url: null
		});

		res.redirect("/");
	}
	catch (ex) {
		console.log(ex);
		res.render('error', { message: 'Error connecting to MongoDB' });
	}
});

router.post('/addPet', async (req, res) => {
	try {
		const user_id = req.body.user_id;

		const schema = Joi.object({
			user_id: Joi.string().alphanum().min(24).max(24).required(),
			name: Joi.string().alphanum().min(2).max(50).required(),
			pet_type: Joi.string().alphanum().min(2).max(150).required()
		});

		const validationResult = schema.validate({
			user_id,
			name: req.body.pet_name,
			pet_type: req.body.pet_type
		});

		if (validationResult.error) {
			res.render('error', { message: 'Invalid pet data' });
			return;
		}

		await petCollection.insertOne({
			name: req.body.pet_name,
			user_id: new ObjectId(user_id),
			pet_type: req.body.pet_type,
			image_id: null,
			image_url: null
		});

		res.redirect(`/showPets?id=${user_id}`);
	}
	catch (ex) {
		console.log(ex);
		res.render('error', { message: 'Error connecting to MongoDB' });
	}
});

router.post('/setUserPic', upload.single('image'), async (req, res) => {
	try {
		const user_id = req.body.user_id;

		if (!req.file) {
			return res.render('error', { message: 'No file uploaded' });
		}

		const schema = Joi.object({
			user_id: Joi.string().alphanum().min(24).max(24).required()
		});

		const validationResult = schema.validate({ user_id });
		if (validationResult.error) {
			res.render('error', { message: 'Invalid user_id' });
			return;
		}

		const image_uuid = uuid();
		const buf64 = req.file.buffer.toString('base64');

		const result = await cloudinary.uploader.upload(
			"data:image/octet-stream;base64," + buf64,
			{ public_id: image_uuid }
		);

		await userCollection.updateOne(
			{ _id: new ObjectId(user_id) },
			{
				$set: {
					image_id: image_uuid,
					image_url: result.secure_url
				}
			}
		);

		res.redirect('/');
	}
	catch (err) {
		console.log(err);
		res.render('error', { message: 'Upload failed' });
	}
});

router.get('/deleteUserImage', async (req, res) => {
	try {
		const user_id = req.query.id;

		await userCollection.updateOne(
			{ _id: new ObjectId(user_id) },
			{ $set: { image_id: null, image_url: null } }
		);

		res.redirect('/');
	}
	catch (err) {
		console.log(err);
		res.render('error', { message: 'Error deleting user image' });
	}
});

module.exports = router;