import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Quote } from './quote.entity';
import { CreateQuoteDto } from './dto/create-quote.dto';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class QuoteService {
  private readonly logger = new Logger(QuoteService.name);
  private readonly cacheKeys = {
    all: 'quotes:all',
    byId: (id: number) => `quotes:${id}`,
  };

  constructor(
    @InjectRepository(Quote)
    private quoteRepository: Repository<Quote>,
    private redisService: RedisService,
  ) {}

  async create(createQuoteDto: CreateQuoteDto): Promise<Quote> {
    const quote = this.quoteRepository.create(createQuoteDto);
    const savedQuote = await this.quoteRepository.save(quote);
    await this.refreshQuotesCache();
    return savedQuote;
  }

  async findRandom(): Promise<Quote | null> {
    let quotes = await this.redisService.get<Quote[]>(this.cacheKeys.all);
    
    if (!quotes) {
      this.logger.debug('Cache miss: findRandom');
      quotes = await this.quoteRepository.find();
      if (quotes.length > 0) {
        await this.redisService.set(this.cacheKeys.all, quotes, 300);
      }
    } else {
      this.logger.debug('Cache hit: findRandom (using cached quotes:all)');
    }

    if (quotes.length === 0) {
      return null;
    }

    const randomIndex = Math.floor(Math.random() * quotes.length);
    const quote = quotes[randomIndex];
    return {
      ...quote,
      author: quote.author || 'Unknown Author',
    };
  }

  async findAll(): Promise<Quote[]> {
    const cached = await this.redisService.get<Quote[]>(this.cacheKeys.all);
    if (cached) {
      this.logger.debug('Cache hit: findAll');
      return cached;
    }

    this.logger.debug('Cache miss: findAll');
    const quotes = await this.quoteRepository.find();
    await this.redisService.set(this.cacheKeys.all, quotes, 300);
    return quotes;
  }

  async findOne(id: number): Promise<Quote | null> {
    const cacheKey = this.cacheKeys.byId(id);
    const cached = await this.redisService.get<Quote>(cacheKey);
    if (cached) {
      this.logger.debug(`Cache hit: findOne:${id}`);
      return cached;
    }

    this.logger.debug(`Cache miss: findOne:${id}`);
    const quote = await this.quoteRepository.findOne({ where: { id } });
    if (quote) {
      await this.redisService.set(cacheKey, quote, 300);
    }
    return quote;
  }

  async remove(id: number): Promise<void> {
    await this.quoteRepository.delete(id);
    await this.refreshQuotesCache();
  }

  private async refreshQuotesCache(): Promise<void> {
    const quotes = await this.quoteRepository.find();
    await this.redisService.set(this.cacheKeys.all, quotes, 300);
  }
}
